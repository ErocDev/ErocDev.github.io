// Draggable: drag an element anywhere; on release it springs back home.
//
// Contract with the rest of the site (the only things others rely on):
// - Classes: `draggable` once set up, `is-dragging` while held,
//   `is-lifted` while held or flying home.
// - Events: LIFT_EVENT when picked up, LAND_EVENT when back home.
// - Moves the element with the `translate` property only. It's separate
//   from `transform`, `scale` and `rotate`, so it never fights other
//   animations on the same element.
// - A press only becomes a drag once the pointer moves a few pixels, so
//   anything clickable inside still gets its clicks; after a real drag,
//   the click that follows letting go is swallowed.

import './draggable.css'
import { prefersReducedMotion } from '../lib/motion.js'
import { stepSpring, isAtRest } from '../lib/spring.js'
import { ZERO, limitLength } from '../lib/vector.js'

export const LIFT_EVENT = 'draggable:lift'
export const LAND_EVENT = 'draggable:land'

const DEFAULTS = {
  stiffness: 170, // higher = snappier pull home
  damping: 16, // lower = bouncier; about 2 * sqrt(stiffness) = no bounce
  maxFlingSpeed: 2000, // px/s; stops a hard flick throwing it off-screen
  flingTimeout: 100, // ms; pointer still this long before release = no fling
  maxFrameTime: 1 / 30, // s; caps one step after a backgrounded tab
}

// How much each new pointer speed reading counts vs. the previous one.
// Smooths out jittery pointer events.
const VELOCITY_SMOOTHING = 0.8

// How far (px) the pointer must move after pressing before it counts as
// a drag. Until then it's still a click, so anything clickable inside
// (e.g. a photo that opens larger) keeps working; a hand never holds
// perfectly still, so 0 would turn every click into a tiny drag.
const DRAG_THRESHOLD = 4

export function makeDraggable(element, options = {}) {
  const settings = { ...DEFAULTS, ...options }
  const controller = new AbortController()
  const { signal } = controller

  let spring = { position: ZERO, velocity: ZERO } // px and px/s from home
  let press = null // pressed, not yet moved far enough to be a drag
  let drag = null // the drag in progress, or null
  let frame = null // requestAnimationFrame id while springing home
  let lifted = false

  element.classList.add('draggable')

  /* ---------- Helpers ---------- */

  function render() {
    const { x, y } = spring.position
    element.style.translate = `${x}px ${y}px`
  }

  function stopSpring() {
    cancelAnimationFrame(frame)
    frame = null
  }

  function lift() {
    if (lifted) return // caught mid-flight: still lifted from before
    lifted = true
    element.classList.add('is-lifted')
    element.dispatchEvent(new CustomEvent(LIFT_EVENT))
  }

  function land() {
    stopSpring()
    spring = { position: ZERO, velocity: ZERO }
    element.style.translate = '' // hand control back to the stylesheet
    element.classList.remove('is-lifted')
    lifted = false
    element.dispatchEvent(new CustomEvent(LAND_EVENT))
  }

  function springHome() {
    if (prefersReducedMotion()) {
      land()
      return
    }

    let lastTime = performance.now()

    function step(now) {
      const dt = Math.min((now - lastTime) / 1000, settings.maxFrameTime)
      lastTime = now

      spring = stepSpring(spring, dt, settings)
      render()

      if (isAtRest(spring)) {
        land()
      } else {
        frame = requestAnimationFrame(step)
      }
    }

    frame = requestAnimationFrame(step)
  }

  /* ---------- Pointer events ---------- */

  // `from` is the pointerdown: grabbing is measured from where the press
  // started, so the element catches up with the pointer when it starts.
  function startDrag(from) {
    stopSpring() // grabbing it mid-flight catches it where it is
    lift()
    element.setPointerCapture(from.pointerId) // keep getting moves even if the pointer outruns it
    element.classList.add('is-dragging')

    drag = {
      pointerId: from.pointerId,
      // Where the pointer is relative to the current offset, so the
      // element doesn't jump to centre itself under the pointer.
      grabX: from.clientX - spring.position.x,
      grabY: from.clientY - spring.position.y,
      lastTime: from.timeStamp,
    }
    spring = { ...spring, velocity: ZERO }
  }

  element.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return // left mouse button / touch / pen only

      const { pointerId, clientX, clientY, timeStamp } = event
      press = { pointerId, clientX, clientY, timeStamp }
      // Flying home: no waiting, any press catches it.
      if (frame) startDrag(press)
    },
    { signal },
  )

  // Images have the browser's own drag (a ghost copy you can drop into
  // other apps), which would take the pointer away mid-drag.
  element.addEventListener('dragstart', (event) => event.preventDefault(), { signal })

  // Pressed but not yet dragging: has the pointer moved far enough?
  // Watched on the whole window, not just the element: until the drag
  // starts, the element isn't capturing the pointer, so a quick flick
  // whose first move already lands outside it would never reach it.
  window.addEventListener(
    'pointermove',
    (event) => {
      if (drag || !press || event.pointerId !== press.pointerId) return
      const distance = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY)
      if (distance >= DRAG_THRESHOLD) {
        startDrag(press)
        move(event)
      }
    },
    { signal },
  )

  // Let go before it became a drag (possibly off the element): a click.
  window.addEventListener(
    'pointerup',
    (event) => {
      if (press?.pointerId === event.pointerId) press = null
    },
    { signal },
  )

  element.addEventListener('pointermove', move, { signal })

  function move(event) {
    if (!drag || event.pointerId !== drag.pointerId) return

    const position = {
      x: event.clientX - drag.grabX,
      y: event.clientY - drag.grabY,
    }

    // Track the speed, so letting go mid-fling carries it into the spring.
    let velocity = spring.velocity
    const seconds = (event.timeStamp - drag.lastTime) / 1000
    if (seconds > 0) {
      const blend = (now, before) =>
        VELOCITY_SMOOTHING * now + (1 - VELOCITY_SMOOTHING) * before
      velocity = {
        x: blend((position.x - spring.position.x) / seconds, velocity.x),
        y: blend((position.y - spring.position.y) / seconds, velocity.y),
      }
    }
    drag.lastTime = event.timeStamp

    spring = { position, velocity }
    render()
  }

  function release(event) {
    if (press?.pointerId === event.pointerId) press = null
    if (!drag || event.pointerId !== drag.pointerId) return

    // It was a drag, not a click: swallow the click the browser sends
    // after letting go, so it doesn't also press whatever is inside.
    // That click comes straight after this event, before any timer, so
    // the timer removes the blocker if no click came at all.
    const swallow = (click) => {
      click.preventDefault()
      click.stopPropagation()
    }
    element.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => element.removeEventListener('click', swallow, { capture: true }))

    // If the pointer stopped before letting go, there's no fling.
    const paused = event.timeStamp - drag.lastTime > settings.flingTimeout
    const velocity = paused ? ZERO : limitLength(spring.velocity, settings.maxFlingSpeed)
    spring = { ...spring, velocity }

    drag = null
    element.classList.remove('is-dragging')
    springHome()
  }

  // pointercancel: the browser took the pointer away (e.g. a phone call).
  element.addEventListener('pointerup', release, { signal })
  element.addEventListener('pointercancel', release, { signal })

  return {
    // Remove everything this added (useful if the element goes away).
    destroy() {
      controller.abort()
      stopSpring()
      element.style.translate = ''
      element.classList.remove('draggable', 'is-dragging', 'is-lifted')
    },
  }
}
