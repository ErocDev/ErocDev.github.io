// The shape of the ocean's surface, shared by the ocean (which draws
// it) and the petals (which float on it), so both always agree on
// exactly where the water is.
//
// Two sine waves of different lengths and speeds, moving in opposite
// directions: on their own each looks mechanical, added together they
// read as water.

// How far the surface is above (−) or below (+) its resting line at
// horizontal position x, in px, at `time` (seconds).
//
// The ocean shader has its own copy (waveOffset in src/shaders/
// ocean.frag), since shaders can't import JavaScript. If the two
// differ, the petals float above or inside the water.
export function waveOffset(x, time) {
  return Math.sin(x * 0.011 + time * 1.1) * 6 + Math.sin(x * 0.027 - time * 1.7) * 3
}

// The tallest a wave gets above or below the resting line, in px.
export const WAVE_HEIGHT = 9
