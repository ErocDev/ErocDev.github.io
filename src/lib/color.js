// Colour helpers. Colours are [r, g, b] arrays with 0–255 channels.

// Turns any CSS colour ("#13213f", "white", "oklch(...)") into [r, g, b]
// by painting one pixel with it and reading it back: the browser does
// all the parsing, so every CSS colour format works.
export function toRgb(cssColor) {
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  probe.fillStyle = cssColor
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

// Blend between colours a and b: amount 0 = a, 1 = b.
export function mix(a, b, amount) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * amount),
    Math.round(a[1] + (b[1] - a[1]) * amount),
    Math.round(a[2] + (b[2] - a[2]) * amount),
  ]
}
