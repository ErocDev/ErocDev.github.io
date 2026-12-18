// Tiny helpers for 2D vectors shaped like { x, y }.
// Pure functions: they never change their inputs.

export const ZERO = Object.freeze({ x: 0, y: 0 })

export function length(vector) {
  return Math.hypot(vector.x, vector.y)
}

// Same direction, but no longer than `max`.
export function limitLength(vector, max) {
  const current = length(vector)
  if (current <= max) return vector
  const shrink = max / current
  return { x: vector.x * shrink, y: vector.y * shrink }
}
