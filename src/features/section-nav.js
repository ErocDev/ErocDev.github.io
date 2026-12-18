// Section nav: marks the link for the section you're in, and moves the
// nav's highlight along with the scroll (styles/section-nav.css).
//
// The links themselves are plain links to the sections' ids: the
// browser does the scrolling. This does two things:
//
// 1. Which section you're in: an IntersectionObserver whose area is
//    shrunk to a line across the middle of the screen (rootMargin -50%
//    from the top and the bottom). Whichever section crosses that line
//    is the current one; its link gets aria-current="location" (screen
//    readers announce "current location", and the CSS styles it), and
//    the nav gets data-current="<its id>" (for its text colour).
//
// 2. Where the highlight is: --position on the nav, a number that
//    follows the scroll smoothly: 0 on the first link, 1 on the second,
//    and in between while one section is scrolling in over another.
//    Each section after the first adds how far it has come up the
//    screen, from 0 (its top at the bottom of the screen) to 1 (its top
//    at the top), clamped. So the highlight glides with your scrolling
//    rather than jumping when the section changes, and because every
//    part is clamped, it can never go past the first or last link.
//
// Markup: a nav with data-section-nav, holding links to "#id"s.
// Returns { destroy }.

export function addSectionNav(nav) {
  const controller = new AbortController()
  const { signal } = controller
  const links = [...nav.querySelectorAll('a[href^="#"]')]
  const sections = links.map((link) => document.getElementById(link.hash.slice(1)))
  if (sections.includes(null)) {
    console.warn('section-nav: a link points to an id that is not on the page', nav)
    return { destroy() {} }
  }
  let frame = null

  /* ---------- 1. The current section ---------- */

  function setCurrent(index) {
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    })
    nav.dataset.current = sections[index].id
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setCurrent(sections.indexOf(entry.target))
      }
    },
    { rootMargin: '-50% 0px -50% 0px' },
  )
  for (const section of sections) observer.observe(section)

  /* ---------- 2. The highlight's position ---------- */

  function measure() {
    frame = null
    let position = 0
    for (const section of sections.slice(1)) {
      const top = section.getBoundingClientRect().top
      position += Math.min(Math.max(1 - top / window.innerHeight, 0), 1)
    }
    nav.style.setProperty('--position', position.toFixed(4))
  }

  // Scroll and resize events can come many times a frame: just note
  // that something changed, and measure once, in the next frame.
  function requestMeasure() {
    frame ??= requestAnimationFrame(measure)
  }
  window.addEventListener('scroll', requestMeasure, { signal, passive: true })
  window.addEventListener('resize', requestMeasure, { signal })
  measure()

  return {
    destroy() {
      controller.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      links.forEach((link) => link.removeAttribute('aria-current'))
      nav.style.removeProperty('--position')
      delete nav.dataset.current
    },
  }
}
