// Carousel: one slide at a time (an image, or a video), with arrows
// either side and dots underneath to pick one.
//
// The sliding itself is plain CSS scroll snapping: the slides sit in a
// row inside a sideways-scrolling box that always settles on a whole
// slide (styles/projects.css). That gives swiping on touch screens for
// free, and without JavaScript it's still a row you can scroll through.
// This adds the arrows and dots, which only scroll that box, and keeps
// the dots in step with wherever it settles, however it got there.
//
// Markup: an element with data-carousel and an aria-label naming what's
// in it, holding the scrolling box (data-carousel-track) of slides.
// - The arrows wrap around: next on the last slide goes to the first.
// - With fewer than two slides, nothing is added.
// - Returns { goTo(index), indexOf(element), destroy }. indexOf says
//   which slide holds an element (-1 if none): for going to a slide by
//   what's in it, when something else counts slides differently (the
//   lightbox only counts images, so a video slide throws its numbers
//   off by one).

import { prefersReducedMotion } from '../lib/motion.js'

const CHEVRON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'

export function addCarousel(carousel) {
  const track = carousel.querySelector('[data-carousel-track]')
  const slides = track ? [...track.children] : []
  if (slides.length < 2) return { goTo() {}, indexOf: () => -1, destroy() {} }

  const controller = new AbortController()
  const { signal } = controller
  let current = 0
  let frame = null
  // While an arrow or dot is scrolling to an image, the box passes
  // through the ones in between; this says not to follow those.
  let heading = false
  let idleTimer = null

  // Tells screen readers this is a carousel, named by its aria-label.
  carousel.setAttribute('role', 'region')
  carousel.setAttribute('aria-roledescription', 'carousel')

  /* ---------- Controls ---------- */

  function makeButton(className, label, html, onClick) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.setAttribute('aria-label', label)
    button.innerHTML = html
    button.addEventListener('click', onClick, { signal })
    return button
  }

  // The same chevron for both; CSS turns the "next" one round.
  // "Slide", not "image": a slide may be a video.
  const previous = makeButton('carousel__arrow carousel__arrow--previous', 'Previous slide', CHEVRON, () =>
    goTo(current - 1),
  )
  const next = makeButton('carousel__arrow carousel__arrow--next', 'Next slide', CHEVRON, () =>
    goTo(current + 1),
  )

  const dotList = document.createElement('div')
  dotList.className = 'carousel__dots'
  const dots = slides.map((_, i) =>
    makeButton('carousel__dot', `Slide ${i + 1} of ${slides.length}`, '', () => goTo(i)),
  )
  dotList.append(...dots)
  carousel.append(previous, next, dotList)

  /* ---------- Moving ---------- */

  // aria-current marks the dot for the image on show (CSS styles it).
  function updateDots() {
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === current)))
  }

  // Every slide is exactly the box's width, so slide i starts at i widths.
  function scrollToCurrent(behavior) {
    track.scrollTo({ left: current * track.clientWidth, behavior })
  }

  function goTo(index) {
    current = (index + slides.length) % slides.length // wraps around
    // Already there (e.g. its own dot): no scroll happens, so there'd be
    // no end of scroll to stop heading.
    heading = Math.abs(track.scrollLeft - current * track.clientWidth) > 1
    scrollToCurrent(prefersReducedMotion() ? 'instant' : 'smooth')
    updateDots()
  }

  // Which image is mostly in view, from how far the box has scrolled.
  function followScroll() {
    if (track.clientWidth === 0) return
    const index = Math.round(track.scrollLeft / track.clientWidth)
    if (index !== current) {
      current = index
      updateDots()
    }
  }

  // Swiping: the dots follow along, once a frame (as with the other
  // scroll listeners on this page). Not while an arrow or dot is
  // scrolling: its image is already marked, and following the images it
  // passes would change where it's going.
  track.addEventListener(
    'scroll',
    () => {
      if (frame === null && !heading) {
        frame = requestAnimationFrame(() => {
          frame = null
          followScroll()
        })
      }
      // Browsers without the scrollend event (older Safari): count the
      // scroll as over once it's been still for 150ms.
      if (!('onscrollend' in window)) {
        clearTimeout(idleTimer)
        idleTimer = setTimeout(settled, 150)
      }
    },
    { signal, passive: true },
  )

  // The scroll has come to rest, whatever started it.
  function settled() {
    heading = false
    followScroll()
  }
  track.addEventListener('scrollend', settled, { signal })

  // When the box changes size, put the current image back in place.
  // This also covers being hidden and shown again (e.g. switching
  // projects): a hidden box loses its scroll position, and comes back on
  // the first image while the dots still point at another.
  const resizeObserver = new ResizeObserver(() => {
    if (track.clientWidth > 0) scrollToCurrent('instant')
  })
  resizeObserver.observe(track)

  carousel.classList.add('is-ready')
  updateDots()

  return {
    goTo,
    indexOf: (element) => slides.findIndex((slide) => slide.contains(element)),
    destroy() {
      controller.abort()
      resizeObserver.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(idleTimer)
      previous.remove()
      next.remove()
      dotList.remove()
      carousel.classList.remove('is-ready')
    },
  }
}
