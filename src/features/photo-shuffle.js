// Photo shuffle: a few frames that each keep swapping to another random
// photo from a list, fading through.
//
// - Each frame changes every `interval` ms, but they take turns, evenly
//   spread: with three frames and 1500ms, one changes every 500ms. All
//   changing at once would be a flash; turns make it a ripple.
// - Never two frames on the same photo, and a frame never "changes" to
//   the photo it already shows: it picks from the ones not on screen
//   (or on their way onto it).
// - It waits while it would be in the way: the frame being looked at
//   (pointer over it, or keyboard focus in it), the page in a background
//   tab, or the frames scrolled out of sight.
// - Reduced motion: no shuffling at all. Pictures changing by themselves
//   are exactly the kind of movement that setting asks to stop.
// - Returns { destroy }.

import { prefersReducedMotion } from '../lib/motion.js'
import { pickRandom } from '../lib/random.js'

const FADE_OUT = 200 // ms
const FADE_IN = 300 // ms

export function addPhotoShuffle(container, { photos, interval = 1500 }) {
  const frames = [...container.children].filter((frame) => frame.querySelector('img'))
  const imageOf = (frame) => frame.querySelector('img')
  // Nothing to shuffle to: every photo is already on screen.
  if (photos.length <= frames.length) return { destroy() {} }

  let turn = 0
  let inView = false
  const busy = new Set() // frames mid-swap
  const coming = new Set() // photos on their way into a frame

  // On screen, or about to be. Compared by the src attribute as written
  // (not img.src, which the browser turns into a full URL).
  function taken() {
    const srcs = new Set(coming)
    for (const frame of frames) srcs.add(imageOf(frame).getAttribute('src'))
    return srcs
  }

  async function swap(frame) {
    const unavailable = taken()
    const photo = pickRandom(photos.filter((photo) => !unavailable.has(photo.src)))
    if (!photo) return

    busy.add(frame)
    coming.add(photo.src)
    const img = imageOf(frame)
    try {
      // Load it first, so it appears whole the moment the old one has
      // faded, not a blank frame while it downloads.
      const next = new Image()
      next.src = photo.src
      await next.decode()

      await img.animate({ opacity: [1, 0] }, { duration: FADE_OUT, easing: 'ease-in' }).finished
      img.src = photo.src
      img.alt = photo.alt
      img.animate({ opacity: [0, 1] }, { duration: FADE_IN, easing: 'ease-out' })
    } catch {
      // Didn't load (missing file?): keep the photo it has.
    } finally {
      busy.delete(frame)
      coming.delete(photo.src)
    }
  }

  function tick() {
    const frame = frames[turn % frames.length]
    turn++
    // Checked every turn, so it follows the setting if it's changed
    // while the page is open.
    if (prefersReducedMotion()) return
    if (!inView || document.hidden || busy.has(frame)) return
    if (frame.matches(':hover, :focus-within')) return
    swap(frame)
  }

  const timer = setInterval(tick, interval / frames.length)

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
  })
  observer.observe(container)

  return {
    destroy() {
      clearInterval(timer)
      observer.disconnect()
    },
  }
}
