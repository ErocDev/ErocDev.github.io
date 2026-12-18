// Scroll progress: reports how far an element has scrolled into view,
// as a number from 0 to 1.
//
// 0 = the element's top is at (or below) the bottom of the screen.
// 1 = the element's top has reached the top of the screen.
//
// It doesn't move or draw anything itself; `onProgress` decides what the
// number does (main.js uses it to cover the dot matrix).
//
// Scroll events can fire many times per frame, so they only note that
// something changed; the work happens once per frame, in
// requestAnimationFrame. Same split as the cursor trail.

export function watchScrollProgress(element, { onProgress }) {
  const controller = new AbortController()
  const { signal } = controller
  let frame = null
  let last = null

  function measure() {
    frame = null
    const top = element.getBoundingClientRect().top
    const progress = Math.min(Math.max(1 - top / window.innerHeight, 0), 1)
    // Skip repeat values (e.g. scrolling about further down the page).
    if (progress !== last) {
      last = progress
      onProgress(progress)
    }
  }

  function schedule() {
    if (frame === null) frame = requestAnimationFrame(measure)
  }

  // `passive`: promises not to block scrolling, so it stays smooth.
  window.addEventListener('scroll', schedule, { signal, passive: true })
  // The screen's height is part of the sum, so resizing changes it too.
  window.addEventListener('resize', schedule, { signal })
  // Right away as well: the page may load already scrolled down (e.g.
  // after a refresh, browsers restore the scroll position).
  measure()

  return {
    destroy() {
      controller.abort()
      cancelAnimationFrame(frame)
    },
  }
}
