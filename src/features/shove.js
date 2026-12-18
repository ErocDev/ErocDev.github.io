// Shove: two boxes sharing one spot, where one knocks the other away.
// Opening, the pusher (e.g. the project cards) slides in whole from off
// the left of the screen, hits the target (e.g. the open project) and
// knocks it off the right. Closing, the target flies home, shoving the
// pusher out ahead of it, and lands with a thump (onLand).
//
// Why a physics loop and not a CSS animation: the boxes affect each
// other. When the target starts moving depends on when the pusher
// reaches it, which depends on the screen's width, so no fixed set of
// keyframes could time it. Instead, every frame works out each box's
// speed and position from simple rules (a spring, a collision, a pull)
// and sets its `translate`. Positions are in pixels from where the box
// sits at rest.
//
// - getTarget(): the box to knock away, asked every frame, since it can
//   change (picking another project while the cards are open).
// - enabled(): whether to animate at all. When it says no, the boxes
//   are simply left where CSS puts them.
// - While moving, the stage has .is-shoving, so CSS can keep both boxes
//   visible until they're out of sight.
// - Returns { open, close, destroy }.

// The pusher coming in: a spring pulling it to its place.
// - Stiffness sets the pace: √stiffness is roughly how many radians of
//   swing per second, so 120 gives one full swing in about 0.6s. Much
//   stiffer whips the cards in so fast the eye loses them.
// - Damping sets how quickly the swinging dies: under 2 × √stiffness
//   (here about 21.9) it overshoots and swings back, the bounce. The
//   lower it is, the more swings before it settles. Close to that
//   limit: one small overshoot and it's still, so the cards can be read
//   straight away.
const STIFFNESS = 120 // per s²
const DAMPING = 18 // per s

// The hit: the target is lighter, so it leaves faster than it was hit,
// and the pusher loses a little of its speed: enough to feel the
// impact, not so much that it visibly stutters.
const KICK = 1.5
const RECOIL = 0.85

// The target coming home: thrown in, then speeding up all the way, so it
// lands hard. The pusher is pulled gently out too, so it always leaves.
const LAUNCH = 1500 // px/s
const PULL = 12000 // px/s²
const PUSHER_PULL = 6000 // px/s²

// How far past the screen's edge counts as gone: room for the shadows.
const MARGIN = 32 // px

// The simulation moves in fixed small steps, however often the screen
// redraws: a 60Hz and a 144Hz screen get the same motion, and a spring
// worked out in big steps drifts from a real one (it loses or gains
// energy). Each frame runs as many steps as the time since the last one
// holds.
const STEP = 1 / 240 // s

// Most time one frame may catch up on: after a slow frame (or the tab
// coming back from the background), the boxes carry on rather than
// jumping to where they'd be by now.
const MAX_FRAME = 1 / 20 // s

export function addShove(stage, { pusher, getTarget, gap = 32, enabled = () => true, onLand }) {
  let mode = 'closed'
  let frame = 0
  let last = 0
  let x = 0 // the pusher
  let vx = 0
  let y = 0 // the target
  let vy = 0
  let target = null
  let offLeft = 0 // the pusher's position once fully off the left
  let offRight = 0 // the target's position once fully off the right

  // The stage itself never moves, so its box says where the screen's
  // edges are relative to the boxes' resting places.
  function measure() {
    const box = stage.getBoundingClientRect()
    offLeft = -box.right - MARGIN
    offRight = document.documentElement.clientWidth - box.left + MARGIN
  }

  function render() {
    const current = getTarget()
    if (target && target !== current) target.style.translate = ''
    target = current
    pusher.style.translate = x ? `${x}px 0` : ''
    if (target) target.style.translate = y ? `${y}px 0` : ''
  }

  // One step of the simulation. Returns true once everything has stopped.
  function step(dt) {
    const width = pusher.offsetWidth

    if (mode === 'open') {
      vx += (-STIFFNESS * x - DAMPING * vx) * dt
      x += vx * dt
      y += vy * dt // once hit, the target just flies

      // Contact: the pusher's right edge (plus the gap) reached the
      // target's left edge. On screen, it's a hit. Off screen (the
      // pusher's overshoot reaching the parked target), the target is
      // just nudged along, without slowing the pusher's bounce.
      if (x + width + gap > y) {
        y = x + width + gap
        if (y < offRight && vy < vx) {
          vy = vx * KICK
          vx *= RECOIL
        }
      }

      // Off screen: it stops there.
      if (y >= offRight) vy = 0
      const settled = Math.abs(x) < 0.5 && Math.abs(vx) < 10
      if (settled) {
        x = 0
        vx = 0
      }
      return settled && y >= offRight
    }

    if (y > 0) {
      vy -= PULL * dt
      y = Math.max(0, y + vy * dt)
    }
    vx -= PUSHER_PULL * dt
    x += vx * dt

    // Contact the other way: the target's left edge reached the pusher's
    // right edge, and shoves it along at its own speed.
    if (x > y - gap - width) {
      x = y - gap - width
      vx = Math.min(vx, vy)
    }

    // Landed: the pusher keeps the speed it was shoved with, so it
    // carries on off the screen by itself.
    if (y === 0 && vy !== 0) {
      vy = 0
      onLand?.()
    }
    if (x <= offLeft) {
      x = offLeft
      vx = 0
    }
    return y === 0 && x === offLeft
  }

  // Time not yet simulated: the leftover after the last whole step.
  let pending = 0

  function tick(now) {
    // max(0, …): the first frame's timestamp can be slightly earlier
    // than when run() read the clock.
    pending += Math.max(0, Math.min((now - last) / 1000, MAX_FRAME))
    last = now
    let done = false
    while (pending >= STEP && !done) {
      done = step(STEP)
      pending -= STEP
    }
    render()
    if (done) {
      frame = 0
      stage.classList.remove('is-shoving')
    } else {
      frame = requestAnimationFrame(tick)
    }
  }

  function run() {
    render() // before the first frame, or the pusher flashes in place
    stage.classList.add('is-shoving')
    if (!frame) {
      last = performance.now()
      pending = 0
      frame = requestAnimationFrame(tick)
    }
  }

  // Not animating: drop everything and leave the boxes to CSS.
  function reset() {
    cancelAnimationFrame(frame)
    frame = 0
    x = vx = y = vy = 0
    render()
    stage.classList.remove('is-shoving')
  }

  function open() {
    mode = 'open'
    if (!enabled()) return reset()
    // Already moving (closed mid-way): carry on from there. Otherwise
    // start from off the left, with the target at home.
    if (!frame) {
      measure()
      x = offLeft
      vx = 0
      y = 0
      vy = 0
    }
    run()
  }

  function close() {
    mode = 'closed'
    if (!enabled()) return reset()
    if (!frame) {
      measure()
      y = offRight
      vx = 0
    }
    // Thrown back in, even if it was still flying out. If it hadn't
    // been knocked away yet, it's already home: nothing to land.
    vy = y > 0 ? Math.min(vy, -LAUNCH) : 0
    run()
  }

  return {
    open,
    close,
    destroy() {
      cancelAnimationFrame(frame)
      pusher.style.translate = ''
      if (target) target.style.translate = ''
      stage.classList.remove('is-shoving')
    },
  }
}
