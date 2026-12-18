// Backdrop switcher: a button that sweeps a dot matrix to a random
// different image, from a random corner.
//
// Knows nothing about where the images come from or how the button
// looks: it's given a button, a dot matrix (from renderDotMatrix) and a
// `getSources` function that returns the image paths to choose from.
// It's a function, not a list, so it's asked fresh on every click: the
// choices can change over time (e.g. with a light/dark theme) without
// this file knowing why.

import { CORNERS } from './dot-matrix.js'
import { pickRandom } from '../lib/random.js'

export function addBackdropSwitcher(button, { matrix, getSources }) {
  const controller = new AbortController()
  let busy = false

  function setBusy(value) {
    busy = value
    // aria-disabled instead of the `disabled` attribute: a disabled
    // button loses keyboard focus, so someone tabbing would be thrown
    // back to the top of the page every time they pressed it.
    button.setAttribute('aria-disabled', String(value))
  }

  button.addEventListener(
    'click',
    async () => {
      if (busy) return // one sweep at a time
      // Also made unavailable from outside (see main.js); aria-disabled
      // doesn't stop clicks by itself.
      if (button.getAttribute('aria-disabled') === 'true') return

      // Nothing to choose from right now: do nothing. (Not hidden, since
      // the list may have images again later.)
      const sources = getSources()
      if (sources.length === 0) return

      setBusy(true)
      // A different image if there is one; with only one image, sweep
      // it in again from a new corner so the button still does something.
      // Asks the matrix what it's showing rather than remembering it
      // here: something else (like a theme change) may have changed it.
      const showing = matrix.getSource()
      const others = sources.filter((src) => src !== showing)
      const next = others.length > 0 ? pickRandom(others) : showing
      try {
        await matrix.setImage(next, { from: pickRandom(CORNERS) })
      } finally {
        // `finally` runs even if loading failed, so the button never
        // gets stuck.
        setBusy(false)
      }
    },
    { signal: controller.signal },
  )

  return {
    destroy() {
      controller.abort()
    },
  }
}
