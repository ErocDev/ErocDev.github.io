// Entry point: loads styles, then attaches behaviour to the page.
// Features don't import each other; any connections between them are
// made here, so each one can be reused or removed on its own.

import '@fontsource-variable/dancing-script'
import './styles/base.css'
import './styles/glass.css'
import './styles/backdrop.css'
import './styles/hero.css'
import './styles/info.css'
import './styles/projects.css'
import './styles/lightbox.css'
import './styles/reveal.css'
import './styles/next-section.css'
import './styles/section-nav.css'
import './styles/footer.css'

import { makeDraggable, LIFT_EVENT, LAND_EVENT } from './features/draggable.js'
import { addHoverShake } from './features/hover-shake.js'
import { renderDotMatrix } from './features/dot-matrix.js'
import { addDotCover } from './features/dot-cover.js'
import { addBackdropSwitcher } from './features/backdrop-switcher.js'
import { backdrops } from './content/backdrops.js'
import { pickRandom } from './lib/random.js'
import { prefersReducedMotion } from './lib/motion.js'
import { addGlassLight } from './features/glass-light.js'
import { addCursorTrail } from './features/cursor-trail.js'
import { addThemeToggle } from './features/theme-toggle.js'
import { getTheme, watchSystemTheme, THEME_EVENT } from './lib/theme.js'
import { CORNERS, TRANSITION_START, TRANSITION_END } from './features/dot-matrix.js'
import { watchScrollProgress } from './features/scroll-progress.js'
import { addPetals } from './features/petals.js'
import { addTabs } from './features/tabs.js'
import { addFilter } from './features/filter.js'
import { addDisclosure } from './features/disclosure.js'
import { addShove } from './features/shove.js'
import { addCarousel } from './features/carousel.js'
import { addLightbox } from './features/lightbox.js'
import { addAutoplay } from './features/autoplay.js'
import { addSectionNav } from './features/section-nav.js'
import { addPhotoShuffle } from './features/photo-shuffle.js'
import { photos } from './content/photos.js'
import { addOcean } from './features/ocean.js'// Behaviour is attached with data-* attributes, so styling classes can
// change without breaking the JavaScript (and vice versa).

for (const element of document.querySelectorAll('[data-hover-shake]')) {
  const shake = addHoverShake(element)

  // If the element is also draggable: no shake while it's held or flying
  // home, because the element moving under a still pointer counts as the
  // pointer "entering" it. Harmless if it isn't draggable: these events
  // just never fire.
  element.addEventListener(LIFT_EVENT, () => {
    shake.finish()
    shake.disable()
  })
  element.addEventListener(LAND_EVENT, () => shake.enable())
}

// data-draggable="mouse": only where the main pointer is a mouse, not on
// touch screens, where dragging would get in the way of scrolling (the
// element takes over every touch that starts on it).
const touchScreen = matchMedia('(pointer: coarse)').matches
for (const element of document.querySelectorAll('[data-draggable]')) {
  if (element.dataset.draggable === 'mouse' && touchScreen) continue
  makeDraggable(element)
}

for (const element of document.querySelectorAll('[data-glass-light]')) {
  addGlassLight(element)
}

// Tab sets, e.g. the project picker and its panels. A search field
// inside (data-filter) hides the tabs that don't match; the tabs are
// then told, so the keyboard skips the hidden ones.
for (const container of document.querySelectorAll('[data-tabs]')) {
  const tabs = addTabs(container)
  for (const input of container.querySelectorAll('input[data-filter]')) {
    addFilter(input, {
      items: [...container.querySelectorAll('[role="tab"]')],
      status: document.getElementById(input.dataset.filterStatus),
      // The clear button sits beside the input, in the same pill.
      clearButton: input.parentElement.querySelector('[data-filter-clear]'),
      noun: 'projects',
      onChange: () => tabs.refresh(),
    })
  }
}

// Show/hide buttons, e.g. "All projects", which opens the project
// picker. If what it opens holds tabs, picking one is what it was opened
// for, so it closes again. A click, not the arrow keys: those select as
// they move, and the list should stay open while browsing it. (Enter and
// Space on a button count as a click.) Focus goes back to the button,
// as the tab it was on is about to be hidden.
for (const button of document.querySelectorAll('[data-disclosure]')) {
  const target = document.getElementById(button.getAttribute('aria-controls'))

  // If what it opens sits in a [data-shove] stage beside something else
  // (the cards and the project panel), opening knocks that something
  // off the screen, and closing brings it flying back, landing with a
  // knock on the button (.is-knocked, a CSS animation, cleared once
  // it's played so it can happen again).
  // Only on wide screens (phones just swap one for the other: the
  // 48rem matches styles/projects.css) and without reduced motion.
  const stage = target?.closest('[data-shove]')
  const shove =
    stage &&
    addShove(stage, {
      pusher: target,
      getTarget: () => stage.querySelector('[role="tabpanel"]:not([hidden])'),
      enabled: () =>
        matchMedia('(width >= 48rem)').matches &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches,
      onLand: () => button.classList.add('is-knocked'),
    })
  button.addEventListener('animationend', () => button.classList.remove('is-knocked'))

  const disclosure = addDisclosure(button, {
    onChange: (open) => (open ? shove?.open() : shove?.close()),
  })
  target?.addEventListener('click', (event) => {
    if (event.target.closest('[role="tab"]')) disclosure.close({ focusButton: true })
  })
}

// Image carousels, e.g. each project's screenshots, and the lightbox
// that shows any image in a data-lightbox group larger when clicked.
// For a carousel that's also a group: after looking through the images
// large, it's left on the last one you saw.
const lightbox = addLightbox()
for (const carousel of document.querySelectorAll('[data-carousel]')) {
  const slides = addCarousel(carousel)
  if (carousel.hasAttribute('data-lightbox')) {
    // By the image itself, not its number: the lightbox only counts
    // images, so with a video slide first its numbers are one short.
    lightbox.addGroup(carousel, {
      onClose: (index, image) => {
        const slide = slides.indexOf(image)
        if (slide >= 0) slides.goTo(slide)
      },
    })
  }
}
for (const group of document.querySelectorAll('[data-lightbox]:not([data-carousel])')) {
  lightbox.addGroup(group)
}

// Videos that play (muted) only while they're on screen, e.g. a
// project's first slide.
for (const video of document.querySelectorAll('video[data-autoplay]')) {
  addAutoplay(video)
}

// Photo frames that keep swapping to other photos of me, from the list
// in content/photos.js.
for (const container of document.querySelectorAll('[data-photo-shuffle]')) {
  addPhotoShuffle(container, { photos, interval: 10000 })
}

// The glass nav on the left: highlights the section you're in.
for (const nav of document.querySelectorAll('[data-section-nav]')) {
  addSectionNav(nav)
}

// Sections that reveal their content as they scroll in. JavaScript only
// passes on how far in they are; styles/reveal.css does the rest.
for (const section of document.querySelectorAll('[data-scroll-reveal]')) {
  watchScrollProgress(section, {
    onProgress: (progress) => section.style.setProperty('--reveal-progress', progress),
  })
}

// The ocean: its surface is the top edge of the named section
// (data-ocean="<section id>"); the canvas sits inside that section, so
// the browser moves the water with the page. It only animates once that
// edge is on screen.
for (const canvas of document.querySelectorAll('canvas[data-ocean]')) {
  const section = document.getElementById(canvas.dataset.ocean)
  if (!section) continue
  const ocean = addOcean(canvas, { getSurface: () => section.getBoundingClientRect() })
  document.addEventListener(THEME_EVENT, () => ocean.refreshColors())
  watchScrollProgress(section, { onProgress: (progress) => ocean.setActive(progress > 0) })
}

// Cherry-blossom petals: fade in as the named section scrolls into view
// (data-petals="<section id>"), or always shown if it doesn't name one.
// With data-petals-water, they land and float on that section's top edge
// (the ocean's surface).
for (const canvas of document.querySelectorAll('canvas[data-petals]')) {
  const water = document.getElementById(canvas.dataset.petalsWater)
  const petals = addPetals(canvas, {
    getWaterline: water ? () => water.getBoundingClientRect().top : null,
  })
  // Their colours come from CSS, which changes with the theme.
  document.addEventListener(THEME_EVENT, () => petals.refreshColors())

  // Two things decide whether they show: how far the named section has
  // scrolled in (fades them in), and whether you're underwater. Once the
  // water's surface has gone above the screen, every petal is out of
  // sight (falling ones above the water, floating ones on it), so they
  // stop completely instead of animating unseen.
  const section = document.getElementById(canvas.dataset.petals)
  let shown = section ? 0 : 1
  let underwater = false
  const update = () => petals.setAmount(underwater ? 0 : shown)

  if (section) {
    watchScrollProgress(section, {
      onProgress: (progress) => {
        shown = progress
        update()
      },
    })
  }
  if (water) {
    // Progress reaches 1 exactly when the section's top (the surface)
    // reaches the top of the screen, and stays 1 below that.
    watchScrollProgress(water, {
      onProgress: (progress) => {
        underwater = progress >= 1
        update()
      },
    })
  }
  update()
}

// Theme: the <head> script already picked one; from here on, follow the
// system setting (until the visitor chooses) and wire up any toggles.
watchSystemTheme()
for (const button of document.querySelectorAll('[data-theme-toggle]')) {
  addThemeToggle(button)
}

// Dot-matrix backdrops: start on a random image of the current theme,
// let any button that names this canvas (data-backdrop-switch="<canvas
// id>") shuffle to another, and sweep to a new one when the theme changes.

// The backdrops to choose from right now: those of the current theme (or
// every one, if a theme has none, so there's always something to show).
// A video's still image instead, for people who prefer reduced motion.
function getBackdropSources() {
  const theme = getTheme()
  const matching = backdrops.filter((backdrop) => backdrop.theme === theme)
  return (matching.length > 0 ? matching : backdrops).map((backdrop) =>
    prefersReducedMotion() && backdrop.still ? backdrop.still : backdrop.src,
  )
}

// Each dot matrix by its canvas, so the cover laid over it (below) can
// pause its video.
const matrices = new Map()

// The dots' grid, shared by the dot matrix and the cover laid over it,
// which must match it exactly to line up. Small dots keep more of the
// image's detail.
const DOT_GRID = { cellSize: 8, gap: 1 }

for (const canvas of document.querySelectorAll('canvas[data-dot-matrix]')) {
  const matrix = renderDotMatrix(canvas, {
    src: pickRandom(getBackdropSources()),
    ...DOT_GRID,
  })
  matrices.set(canvas, matrix)

  for (const button of document.querySelectorAll(`[data-backdrop-switch="${canvas.id}"]`)) {
    addBackdropSwitcher(button, { matrix, getSources: getBackdropSources })
  }

  // New theme, new picture: the sweep doubles as the theme transition.
  document.addEventListener(THEME_EVENT, () => {
    matrix.setImage(pickRandom(getBackdropSources()), { from: pickRandom(CORNERS) })
  })

  // While the picture is changing (the first load included), the buttons
  // that would change it again wait. aria-disabled, not `disabled`, so
  // keyboard focus stays on the button; each feature ignores clicks
  // while it's set, and CSS shows it.
  const controls = document.querySelectorAll(
    `[data-backdrop-switch="${canvas.id}"], [data-theme-toggle]`,
  )
  function lockControls(locked) {
    for (const control of controls) control.setAttribute('aria-disabled', String(locked))
  }
  canvas.addEventListener(TRANSITION_START, () => lockControls(true))
  canvas.addEventListener(TRANSITION_END, () => lockControls(false))
  // The first image started loading before these listeners existed.
  lockControls(matrix.isTransitioning())

  // The trail only reports where the pointer went; the matrix decides
  // what lighting up a point looks like.
  if (canvas.hasAttribute('data-cursor-trail')) {
    addCursorTrail(canvas, { onPoint: (x, y) => matrix.lightAt(x, y) })
  }
}

// The cover over the dots: scrolling the named section into view turns
// them into a plain colour, dot by dot. Once they're all covered, a
// video backdrop under it pauses: nobody can see it, so it would only
// use up battery.
for (const canvas of document.querySelectorAll('canvas[data-dot-cover]')) {
  const section = document.getElementById(canvas.dataset.dotCover)
  if (!section) continue
  const cover = addDotCover(canvas, DOT_GRID)
  // The dot matrix it covers: the one in the same backdrop.
  const matrix = matrices.get(canvas.parentElement.querySelector('canvas[data-dot-matrix]'))
  // The colour is the page background, which changes with the theme.
  document.addEventListener(THEME_EVENT, () => cover.refreshColors())
  watchScrollProgress(section, {
    onProgress: (progress) => {
      cover.setProgress(progress)
      matrix?.setPaused(progress >= 1)
    },
  })
}
