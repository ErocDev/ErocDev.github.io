// Petals: cherry-blossom petals drifting down a <canvas>, and, if there's
// water, landing on it and floating.
//
// Each petal falls, sways from side to side, spins, and "flutters":
// it's squashed sideways as it turns, like a real petal tumbling, and
// shows its darker back while turned over. Petals have a random depth:
// far ones are smaller, slower and fainter, which makes the scene feel
// layered instead of flat.
//
// When a falling petal reaches the water's surface it lands: it lies
// flat, bobs on the waves (the same waves the ocean draws, from
// lib/waves.js), drifts slowly with the current, and after a while
// fades away.
//
// Petals live in the page, not on the screen: each one's height is
// measured from the top of the page, so scrolling moves them like the
// text, and one you scroll past is still there when you scroll back.
// The canvas is one screen tall (far cheaper than a page-tall one), and
// CSS moves it: stuck to the screen while the water is below it, then
// moving with the page once the water's in view, so floating petals
// stay on the waterline while scrolling (.petals in
// styles/backdrop.css). So petals are drawn relative to where the canvas
// is. Each frame draws only the petals that are in view. New petals
// appear just above the top of the screen.
// A petal goes away only when its time is up (it fades out), never for
// being out of view, and there's a cap on how many exist at once.
//
// - getWaterline(): optional; returns the surface's resting height on
//   screen in px, asked every frame. Without it, petals just fall.
// - setAmount(0 → 1) fades the whole layer in or out (main.js ties it
//   to scrolling). At 0 the animation stops completely, and time stops
//   for the petals too.
// - Colours come from CSS: --petal-color (front) and --petal-back.
//   Call refreshColors() after they change (e.g. a theme switch).
// - Skipped under reduced motion: a screen full of moving things is
//   exactly what that setting asks to avoid.
// - Returns { setAmount, refreshColors, destroy }.

import { prefersReducedMotion } from '../lib/motion.js'
import { waveOffset } from '../lib/waves.js'

const DEFAULTS = {
  density: 1 / 20000, // petals per square CSS pixel on screen (about 50 on a laptop)
  maxPetals: 150, // most that exist at once, in view or not; at the cap, none appear
  lifetime: [45, 75], // s a falling petal lasts before fading away
  wind: 14, // px per second drift to the right, for the nearest petals
  current: 0.25, // floating petals drift at this share of the wind
  floatTime: [10, 18], // s a landed petal floats for, before fading
  maxFrameTime: 1 / 20, // s; caps a frame's step so a stalled tab doesn't jump
}

const FALLBACK_FRONT = '#ffc8dc'
const FALLBACK_BACK = '#f29bbb'
// The narrowest a petal gets when side-on, so it never vanishes.
const EDGE_ON_WIDTH = 0.15
// A floating petal is seen from low down, so it looks squashed flat.
const LYING_FLAT = 0.45
// Seconds a petal takes to fade away at the end of its time.
const FADE_TIME = 1.5
// A petal's average fall speed in px per second: the average of
// (22 + random × 26) is 35, times the average depth, 0.675. Used to work
// out how often new petals must appear to keep the screen evenly filled.
const AVERAGE_FALL = 35 * 0.675

export function addPetals(canvas, { getWaterline = null, ...options } = {}) {
  if (prefersReducedMotion()) {
    return { setAmount() {}, refreshColors() {}, destroy() {} }
  }

  const settings = { ...DEFAULTS, ...options }
  const context = canvas.getContext('2d')

  // Kept in depth order, far to near, so near petals are drawn on top.
  const petals = []
  let width = 0
  let height = 0
  let ratio = 1
  let amount = 0
  let frame = null
  let lastTime = 0
  let spawnDue = 0 // petals owed by the spawn rate; one appears per whole 1
  let filled = false
  let colors = readColors()

  /* ---------- Setup ---------- */

  function readColors() {
    const style = getComputedStyle(canvas)
    return {
      front: style.getPropertyValue('--petal-color').trim() || FALLBACK_FRONT,
      back: style.getPropertyValue('--petal-back').trim() || FALLBACK_BACK,
    }
  }

  // A petal with random looks and motion, at height `y` on the page
  // (px from the top of the page, not the screen).
  function makePetal(y) {
    const depth = 0.35 + Math.random() * 0.65 // 0.35 = far away → 1 = close
    const size = (5 + Math.random() * 4) * depth
    const [shortestLife, longestLife] = settings.lifetime
    const [shortestFloat, longestFloat] = settings.floatTime
    return {
      depth,
      size,
      x: Math.random() * (width + 100) - 100, // a little off the left, for the wind
      y,
      fall: (22 + Math.random() * 26) * depth, // px per second
      swayAmount: 10 + Math.random() * 30, // px either side
      swaySpeed: 0.6 + Math.random() * 0.9, // radians per second
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.6, // radians per second
      flipSpeed: 1 + Math.random() * 2.5,
      // Each petal starts at a different point in its sway and flutter,
      // so they don't all move in step.
      time: Math.random() * 100,
      opacity: 0.45 + depth * 0.5,
      age: 0, // s since it appeared
      life: shortestLife + Math.random() * (longestLife - shortestLife),
      floating: false,
      floatAge: 0, // s since it landed
      floatLife: shortestFloat + Math.random() * (longestFloat - shortestFloat),
    }
  }

  // Adds a petal in its place in the depth order.
  function addPetal(petal) {
    const index = petals.findIndex((other) => other.depth > petal.depth)
    if (index === -1) petals.push(petal)
    else petals.splice(index, 0, petal)
  }

  // The first time they show: scatter petals over this screen and the
  // one below it, so they don't all start at the top, and the next bit
  // you scroll into isn't empty. Only above the water, if there is one.
  function fill() {
    filled = true
    const top = window.scrollY
    const waterline = readWaterline()
    const bottom = top + (waterline === null ? height * 2 : Math.min(height * 2, waterline))
    const count = Math.round(width * (bottom - top) * settings.density)
    for (let i = 0; i < Math.min(count, settings.maxPetals); i++) {
      addPetal(makePetal(top + Math.random() * (bottom - top)))
    }
  }

  // Matches the canvas to its size on screen. Petals don't need to change:
  // how many appear already follows the width (see step()).
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (width === 0 || height === 0) return
    // Capped at 2: phones are often 3, which would mean a canvas of over
    // 2.5 million pixels cleared and redrawn every frame. Petals are small
    // and soft, so 2 looks the same at less than half the pixels.
    ratio = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    // Resizing clears the canvas; redraw if it's showing.
    if (amount > 0) draw(lastTime / 1000, where())
  }

  function readWaterline() {
    return getWaterline ? getWaterline() : null
  }

  // Where things are this frame: the page's scroll position, the
  // canvas's top on screen, and the water's resting line on screen (or
  // null).
  function where() {
    return {
      scroll: window.scrollY,
      top: canvas.getBoundingClientRect().top,
      waterline: readWaterline(),
    }
  }

  /* ---------- Animation ---------- */

  function sway(petal) {
    return Math.sin(petal.time * petal.swaySpeed) * petal.swayAmount
  }

  // Moves one petal on by `dt` seconds. `water`: the surface's height on
  // the page, or null. Returns true once the petal is done with.
  function move(petal, dt, time, water) {
    petal.time += dt

    if (petal.floating) {
      petal.floatAge += dt
      petal.x += settings.wind * settings.current * dt
      petal.rotation += petal.spin * 0.2 * dt // a slow turn on the water
      // Floated its time, drifted off the side, or the water's gone.
      return petal.floatAge > petal.floatLife || petal.x - petal.size * 2 > width || water === null
    }

    petal.age += dt
    petal.y += petal.fall * dt
    petal.x += settings.wind * petal.depth * dt
    petal.rotation += petal.spin * dt

    // Landing: wherever the water is, in view or not, so a petal is
    // never left under the surface.
    if (water !== null) {
      const x = petal.x + sway(petal)
      if (petal.y >= water + waveOffset(x, time)) {
        petal.floating = true
        petal.floatAge = 0
        // Keep it where it touched down, then stop the side-to-side sway.
        petal.x = x
        petal.swayAmount = 0
        return false
      }
    }

    // Its time is up, or it's blown off the right-hand side.
    return petal.age > petal.life || petal.x - petal.swayAmount - petal.size * 2 > width
  }

  // The petal's outline, centred on (0, 0): narrow at the base, round at
  // the top, with the little notch in the middle of the top edge that
  // makes it read as sakura rather than just an oval.
  function tracePetal(s) {
    context.beginPath()
    context.moveTo(0, s)
    context.bezierCurveTo(-s * 0.95, s * 0.35, -s * 0.85, -s, -s * 0.28, -s)
    context.lineTo(0, -s * 0.72)
    context.lineTo(s * 0.28, -s)
    context.bezierCurveTo(s * 0.85, -s, s * 0.95, s * 0.35, 0, s)
    context.closePath()
  }

  // `view`: from where(). Heights are worked out in the canvas, from its
  // top.
  function drawPetal(petal, time, view) {
    if (petal.floating) {
      if (view.waterline === null) return
      // Rides the wave, sitting slightly up out of the water.
      const y = view.waterline - view.top + waveOffset(petal.x, time) - petal.size * 0.2
      if (y < -petal.size * 2 || y > height + petal.size * 2) return // out of view
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.translate(petal.x, y)
      // Lying on the water: squashed flat, then turned in that plane.
      context.scale(1, LYING_FLAT)
      context.rotate(petal.rotation)
      tracePetal(petal.size)
      // Fades out over its last moments, instead of vanishing.
      const fade = Math.min(1, (petal.floatLife - petal.floatAge) / FADE_TIME)
      context.globalAlpha = petal.opacity * fade
      context.fillStyle = colors.front
      context.fill()
      return
    }

    const y = petal.y - view.scroll - view.top // page height → canvas height
    if (y < -petal.size * 2 || y > height + petal.size * 2) return // out of view
    // Flutter: -1 → 1 as it turns over. Its size is how wide the petal
    // looks; its sign says which side faces us.
    const turn = Math.cos(petal.time * petal.flipSpeed)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.translate(petal.x + sway(petal), y)
    context.rotate(petal.rotation)
    context.scale(Math.max(Math.abs(turn), EDGE_ON_WIDTH), 1)
    tracePetal(petal.size)
    // Fades out at the end of its time, like the floating ones.
    const fade = Math.min(1, (petal.life - petal.age) / FADE_TIME)
    context.globalAlpha = petal.opacity * fade
    context.fillStyle = turn >= 0 ? colors.front : colors.back
    context.fill()
  }

  function draw(time, view) {
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, canvas.width, canvas.height)
    // In depth order (see addPetal), so near petals cover far ones.
    for (const petal of petals) drawPetal(petal, time, view)
    context.globalAlpha = 1
  }

  function step(now) {
    // Frame-rate independent: move by the real time passed, capped.
    const dt = Math.min((now - lastTime) / 1000, settings.maxFrameTime)
    lastTime = now
    const time = now / 1000 // the waves' clock, shared with the ocean
    const view = where()
    const { scroll } = view
    const water = view.waterline === null ? null : view.waterline + scroll

    // New petals, just above the top of the screen, as often as it takes
    // to keep the screen about as full as `density`: the number falling
    // into view across the top edge each second. Past the cap, none.
    spawnDue += settings.density * width * AVERAGE_FALL * dt
    while (spawnDue >= 1) {
      spawnDue -= 1
      if (petals.length < settings.maxPetals) addPetal(makePetal(scroll - 20))
    }

    // Move them all, dropping the ones that are done. The survivors are
    // packed down in place, which keeps the depth order.
    let kept = 0
    for (const petal of petals) {
      if (!move(petal, dt, time, water)) petals[kept++] = petal
    }
    petals.length = kept

    draw(time, view)
    // Keep going only while visible.
    frame = amount > 0 ? requestAnimationFrame(step) : null
  }

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  resize()

  return {
    setAmount(value) {
      amount = Math.min(Math.max(value, 0), 1)
      // The fade itself is the canvas's CSS opacity: the browser blends
      // the whole layer, instead of every petal being redrawn fainter.
      canvas.style.opacity = amount
      if (amount > 0 && frame === null) {
        if (!filled && width > 0) fill()
        lastTime = performance.now()
        frame = requestAnimationFrame(step)
      }
    },
    refreshColors() {
      colors = readColors()
      if (amount > 0) draw(lastTime / 1000, where())
    },
    destroy() {
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
    },
  }
}
