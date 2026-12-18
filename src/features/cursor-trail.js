// Cursor trail: follows the pointer across an element and reports
// points along a smoothed version of its path, in pixels from the
// element's top-left.
//
// It doesn't draw anything itself: what happens at each point is up to
// `onPoint` (main.js connects it to the dot matrix's lightAt).
//
// Smoothing: the trail doesn't follow the pointer directly. A "follower"
// point chases it, closing part of the gap each frame (like something
// on a soft elastic). Shaky or jerky mouse movement gets averaged into
// smooth curves, and sudden jumps become quick glides.
//
// The gaps between frames are filled in with a point every `spacing`
// px, so even a fast glide leaves a solid line instead of spots.

import { prefersReducedMotion } from '../lib/motion.js'

const DEFAULTS = {
  spacing: 4, // px between filled-in points
  // How lazily the follower chases the pointer, in seconds: roughly the
  // time it takes to close 63% of the gap. Higher = smoother but laggier.
  smoothing: 0.12,
  maxFrameTime: 1 / 20, // s; caps a long frame (e.g. after switching tabs)
}

export function addCursorTrail(element, { onPoint, ...options }) {
  // Decorative motion: leave it out for people who asked for less.
  if (prefersReducedMotion()) return { destroy() {} }

  const { spacing, smoothing, maxFrameTime } = { ...DEFAULTS, ...options }
  const controller = new AbortController()
  const { signal } = controller

  let target = null // where the pointer is: { x, y, pointerId }
  let follower = null // where the trail has got to: { x, y }
  let frame = null
  let lastTime = 0

  function handleMove(event) {
    const box = element.getBoundingClientRect()
    const point = {
      x: event.clientX - box.left,
      y: event.clientY - box.top,
      pointerId: event.pointerId,
    }

    // A new pointer (or the first move): start the trail right here,
    // rather than gliding over from wherever the last one ended.
    if (!follower || target?.pointerId !== point.pointerId) {
      follower = { x: point.x, y: point.y }
      onPoint(point.x, point.y)
    }
    target = point

    if (frame === null) {
      lastTime = performance.now()
      frame = requestAnimationFrame(step)
    }
  }

  // Each frame: move the follower part of the way to the pointer, and
  // light the path it travelled.
  function step(now) {
    const dt = Math.min((now - lastTime) / 1000, maxFrameTime)
    lastTime = now

    // 1 - e^(-dt / smoothing): the share of the gap to close this frame.
    // Using time (not a fixed share per frame) makes it feel the same on
    // 60 Hz and 144 Hz screens.
    const amount = 1 - Math.exp(-dt / smoothing)
    const next = {
      x: follower.x + (target.x - follower.x) * amount,
      y: follower.y + (target.y - follower.y) * amount,
    }

    const steps = Math.ceil(Math.hypot(next.x - follower.x, next.y - follower.y) / spacing)
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      onPoint(follower.x + (next.x - follower.x) * t, follower.y + (next.y - follower.y) * t)
    }
    follower = next

    // Caught up: stop until the pointer moves again.
    const caughtUp = Math.hypot(target.x - follower.x, target.y - follower.y) < 0.5
    frame = caughtUp ? null : requestAnimationFrame(step)
  }

  // Forget the path when the pointer leaves the page or a finger lifts,
  // so the next trail starts fresh instead of gliding across the screen.
  function forget() {
    cancelAnimationFrame(frame)
    frame = null
    target = null
    follower = null
  }

  // Listen on the whole document, not the element: the title and button
  // sit on top of the backdrop, and the trail should pass under them.
  // `passive`: promises not to block scrolling, so touch scrolling stays smooth.
  document.addEventListener('pointermove', handleMove, { signal, passive: true })
  document.documentElement.addEventListener('pointerleave', forget, { signal })
  // A mouse button going up doesn't end the trail; a finger lifting does.
  document.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerType !== 'mouse') forget()
    },
    { signal },
  )
  document.addEventListener('pointercancel', forget, { signal })

  return {
    destroy() {
      forget()
      controller.abort()
    },
  }
}
