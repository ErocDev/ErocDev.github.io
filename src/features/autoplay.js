// Autoplay: a muted video that plays only while it's mostly on screen,
// and pauses as soon as it isn't.
//
// "On screen" covers more than it sounds: an IntersectionObserver
// measures what can actually be seen, after anything that cuts it off.
// So in a carousel, a video slide scrolled out of the box counts as off
// screen; so does one in a hidden panel, or one pushed off the edge.
// Nothing here needs to know about any of those.
//
// - Muted, or browsers won't let it start by itself. The video's own
//   controls (the `controls` attribute) let people unmute it or pause
//   it, and pausing it yourself sticks: it won't restart when it comes
//   back into view, until you play it again.
// - Reduced motion: it never starts by itself; press play.
// - Markup: <video muted loop playsinline controls data-autoplay>.
// - Returns { destroy }.

import { prefersReducedMotion } from '../lib/motion.js'

// How much of it must be visible to play: most of it, so a slide
// half-swiped in doesn't start.
const VISIBLE = 0.6

export function addAutoplay(video) {
  const controller = new AbortController()
  const { signal } = controller
  let visible = false
  let pausedByUs = false // our pause, not the visitor's
  let pausedByVisitor = false

  video.muted = true // the attribute alone isn't always enough

  function update() {
    const shouldPlay = visible && !pausedByVisitor && !document.hidden && !prefersReducedMotion()
    if (shouldPlay && video.paused) {
      // play() is refused if the browser blocks autoplay (e.g. a battery
      // saver): then it just stays paused, with its controls.
      video.play().catch(() => {})
    } else if (!shouldPlay && !video.paused) {
      pausedByUs = true
      video.pause()
    }
  }

  // Tell the two kinds of pause apart: the pause event fires for both.
  video.addEventListener(
    'pause',
    () => {
      if (!pausedByUs) pausedByVisitor = true
      pausedByUs = false
    },
    { signal },
  )
  video.addEventListener('play', () => (pausedByVisitor = false), { signal })

  const observer = new IntersectionObserver(
    ([entry]) => {
      visible = entry.intersectionRatio >= VISIBLE
      update()
    },
    { threshold: [0, VISIBLE] },
  )
  observer.observe(video)

  // A background tab: no point playing to nobody.
  document.addEventListener('visibilitychange', update, { signal })

  return {
    destroy() {
      controller.abort()
      observer.disconnect()
    },
  }
}
