// Dot cover: covers the dot matrix with a plain colour, dot by dot,
// driven by scrolling. It's its own <canvas> laid over the dots and
// drawn by a WebGL shader (src/shaders/dot-cover.frag), so the dot
// matrix itself is never redrawn while you scroll.
//
// Why not draw it on the dot-matrix canvas? That meant repainting
// thousands of dots every scroll frame, which the browser couldn't keep
// up with: scrolling stuttered. Here a scroll frame is one draw call,
// done by the graphics card, however many dots there are.
//
// - The grid must match the dot matrix's: pass the same cellSize and gap
//   (main.js gives both the same numbers).
// - setProgress(0 → 1): 0 = nothing covered, 1 = all plain colour.
//   Only draws when the value changes.
// - Colour from CSS: --dot-cover-color. Call refreshColors() after it
//   changes (main.js does on a theme change).
// - Without WebGL (very rare) the canvas just fades in as a flat colour
//   (the .is-fallback styles), so the page still ends up plain.
// - Returns { setProgress, refreshColors, destroy }.

import { toRgb } from '../lib/color.js'
// `?raw` is a Vite feature: imports the file's text as a string.
import fragmentSource from '../shaders/dot-cover.frag?raw'

const DEFAULTS = {
  cellSize: 14, // px between dot centres (as in dot-matrix.js)
  gap: 2, // px between neighbouring dots (as in dot-matrix.js)
  band: 0.3, // how gradual each dot's fade is, as a share of the height
  scatter: 0.3, // how ragged the edge is: 0 = straight line, 1 = fully random
  // The most drawing-buffer pixels per CSS pixel. The shader is cheap,
  // so full density is fine; capped so 3× phone screens don't overdo it.
  maxRatio: 2,
}

const FALLBACK_COLOR = '#070b14'

// One big triangle that covers the whole canvas; the fragment shader
// then colours every pixel inside it (same as features/ocean.js).
const VERTEX_SOURCE = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`

export function addDotCover(canvas, options = {}) {
  const settings = { ...DEFAULTS, ...options }
  let progress = 0

  // premultipliedAlpha: the shader's output is colour × alpha, which is
  // what the page expects when blending the canvas over the dots.
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false })
  if (!gl) return addFallback(canvas)

  let program = null
  let uniforms = {}
  let width = 0
  let height = 0
  let color = readColor()

  /* ---------- WebGL setup ---------- */

  function compile(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`dot-cover: shader didn't compile:\n${gl.getShaderInfoLog(shader)}`)
    }
    return shader
  }

  // Builds the program and the triangle. Run again if the graphics card
  // resets (the WebGL "context" is lost), which throws all of it away.
  function setUp() {
    program = gl.createProgram()
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SOURCE))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`dot-cover: shader didn't link:\n${gl.getProgramInfoLog(program)}`)
    }
    gl.useProgram(program)

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    for (const name of [
      'uResolution',
      'uScale',
      'uProgress',
      'uCellSize',
      'uRadius',
      'uBand',
      'uScatter',
      'uColor',
    ]) {
      uniforms[name] = gl.getUniformLocation(program, name)
    }
    // These never change, so they're sent once.
    gl.uniform1f(uniforms.uCellSize, settings.cellSize)
    gl.uniform1f(uniforms.uRadius, (settings.cellSize - settings.gap) / 2)
    gl.uniform1f(uniforms.uBand, settings.band)
    gl.uniform1f(uniforms.uScatter, settings.scatter)
    gl.uniform3fv(uniforms.uColor, color)
  }

  /* ---------- Colour ---------- */

  function readColor() {
    const value = getComputedStyle(canvas).getPropertyValue('--dot-cover-color').trim()
    // Shaders work with colours as 0 → 1, not 0 → 255.
    return toRgb(value || FALLBACK_COLOR).map((channel) => channel / 255)
  }

  /* ---------- Drawing ---------- */

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (width === 0 || height === 0) return
    const ratio = Math.min(window.devicePixelRatio || 1, settings.maxRatio)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    gl.viewport(0, 0, canvas.width, canvas.height)
    draw()
  }

  function draw() {
    // Nothing covered: just clear, no need to run the shader at all.
    if (progress <= 0 || width === 0) {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    gl.uniform2f(uniforms.uResolution, width, height)
    gl.uniform1f(uniforms.uScale, canvas.width / width)
    gl.uniform1f(uniforms.uProgress, progress)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /* ---------- Start ---------- */

  try {
    setUp()
  } catch (error) {
    console.warn(error.message)
    return addFallback(canvas)
  }

  // If the graphics card resets, wait for it to come back, then rebuild.
  canvas.addEventListener('webglcontextlost', (event) => event.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => {
    uniforms = {}
    setUp()
    resize()
  })

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  resize()

  return {
    setProgress(value) {
      const next = Math.min(Math.max(value, 0), 1)
      if (next === progress) return
      progress = next
      draw()
    },
    refreshColors() {
      color = readColor()
      gl.uniform3fv(uniforms.uColor, color)
      draw()
    },
    destroy() {
      resizeObserver.disconnect()
    },
  }
}

// No WebGL: the whole canvas fades in as one flat colour instead of dot
// by dot. Plainer, but the page still ends up an even colour.
function addFallback(canvas) {
  console.warn('dot-cover: WebGL is not available, so the cover is a plain fade')
  canvas.classList.add('is-fallback')
  return {
    setProgress(value) {
      canvas.style.opacity = Math.min(Math.max(value, 0), 1)
    },
    refreshColors() {}, // the colour comes straight from CSS
    destroy() {},
  }
}
