// A 2D spring pulling towards (0, 0).
// Pure maths, no DOM: easy to reuse anywhere and to test on its own.

import { length } from './vector.js'

/**
 * Advances the spring by one time step and returns the new state.
 * Hooke's law (pull towards home) plus friction (damping).
 *
 * @param {{ position: {x, y}, velocity: {x, y} }} state  px and px/s
 * @param {number} dt  seconds since the last step
 * @param {{ stiffness: number, damping: number }} settings
 */
export function stepSpring({ position, velocity }, dt, { stiffness, damping }) {
  const acceleration = {
    x: -stiffness * position.x - damping * velocity.x,
    y: -stiffness * position.y - damping * velocity.y,
  }
  const nextVelocity = {
    x: velocity.x + acceleration.x * dt,
    y: velocity.y + acceleration.y * dt,
  }
  return {
    position: {
      x: position.x + nextVelocity.x * dt,
      y: position.y + nextVelocity.y * dt,
    },
    velocity: nextVelocity,
  }
}

// Close enough to home, and slow enough, to call it settled.
export function isAtRest({ position, velocity }, { maxDistance = 0.5, maxSpeed = 10 } = {}) {
  return length(position) < maxDistance && length(velocity) < maxSpeed
}
