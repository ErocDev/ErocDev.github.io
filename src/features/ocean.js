// Ocean: realistic water on a screen-sized <canvas>, whose surface is an
// element's top edge (main.js uses the projects section's). Scroll the
// element up and the water rises up the screen, until you're underneath
// it.
//
// CSS moves the canvas, not this script: it sits just above the
// element's top and moves with the page, then sticks to the top of the
// screen once you're under (.ocean in styles/backdrop.css). That keeps
// the surface exactly on the page while scrolling, which a script can't
// on phones (it runs a frame behind their scrolling). So everything is
// drawn relative to where the canvas is.
//
// The water itself is drawn by a WebGL shader (src/shaders/ocean.frag):
// a small program on the graphics card that works out every pixel's
// colour each frame. This file only sets WebGL up and feeds the shader
// a few numbers ("uniforms"): the time, where the surface is, the
// colours, and so on.
//
// - getSurface() → the element's DOMRect (top = the surface's screen
//   position), asked every frame.
// - setActive(true/false): animate or stop. main.js turns it on once
//   the surface reaches the screen; off, it costs nothing.
// - Colours from CSS: --ocean-surface, --ocean-deep, --ocean-abyss and
//   --ocean-light. Call refreshColors() after they change.
// - Reduced motion: still drawn and still follows scrolling, but time
//   stands still, so nothing moves on its own.
// - Touch screens get a lighter version: fewer pixels, fewer layers.
// - Without WebGL (very rare) there's no ocean; the section's text
//   still shows over the page background.
// - Returns { setActive, refreshColors, destroy }.

import { prefersReducedMotion } from '../lib/motion.js'
import { toRgb } from '../lib/color.js'
import { WAVE_HEIGHT } from '../lib/waves.js'
// `?raw` is a Vite feature: imports the file's text as a string.
import fragmentSource from '../shaders/ocean.frag?raw'

// Touch screens (phones, tablets) have much weaker graphics chips than
// laptops, so there the water is drawn smaller and with fewer layers.
const TOUCH_SCREEN = window.matchMedia('(pointer: coarse)').matches

const DEFAULTS = {
  // Drawing-buffer pixels per CSS pixel. Below 1 means fewer pixels for
  // the shader to work out (much faster), and the browser smoothly
  // scales the result up. Water is soft, so it isn't noticeable.
  // 0.5 is about 2.25 times fewer pixels than 0.75.
  renderScale: TOUCH_SCREEN ? 0.5 : 0.75,
  // Compiles the shader with LOW_QUALITY defined, which leaves out its
  // costliest layers (see src/shaders/ocean.frag).
  lowQuality: TOUCH_SCREEN,
  // The most drawing-buffer pixels to use, however big the screen. The
  // shader's cost grows with the pixel count, so this keeps it about the
  // same on a 4K monitor as on a laptop (about 0.7 million: a 1280×800
  // window at 0.75 is 0.58 million).
  maxPixels: 700_000,
  burstTime: 1.6, // s the extra bubbles last after going under
}

const FALLBACK_COLORS = {
  surface: '#1f6b80',
  deep: '#0a2f47',
  abyss: '#020810',
  light: '#d2f6ff',
}

// The vertex shader only places one big triangle that covers the whole
// canvas; the fragment shader then colours every pixel inside it.
const VERTEX_SOURCE = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`

export function addOcean(canvas, { getSurface, ...options }) {
  const settings = { ...DEFAULTS, ...options }
  const stillWater = prefersReducedMotion()
  const noOcean = { setActive() {}, refreshColors() {}, destroy() {} }

  // premultipliedAlpha: the shader's output is colour × alpha, which is
  // what the page expects when blending the canvas over what's behind.
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false })
  if (!gl) {
    console.warn('ocean: WebGL is not available, so the ocean is not drawn')
    return noOcean
  }

  let program = null
  let uniforms = {}
  let width = 0
  let height = 0
  let active = false
  let frame = null
  let wasUnder = false // was the surface above the top of the screen last frame
  let burstStart = -Infinity
  let colors = readColors()

  /* ---------- WebGL setup ---------- */

  function compile(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`ocean: shader didn't compile:\n${gl.getShaderInfoLog(shader)}`)
    }
    return shader
  }

  // Builds the program and the triangle. Also run again if the graphics
  // card resets (the "context" is lost, e.g. after a driver update or
  // the laptop sleeping), which throws away everything WebGL held.
  function setUp() {
    program = gl.createProgram()
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SOURCE))
    // A #define at the very top switches the shader's #ifdef blocks.
    // They're settled once, when it compiles, so the parts left out cost
    // nothing per pixel (unlike an `if`, which every pixel would run).
    const source = settings.lowQuality ? `#define LOW_QUALITY\n${fragmentSource}` : fragmentSource
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, source))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`ocean: shader didn't link:\n${gl.getProgramInfoLog(program)}`)
    }
    gl.useProgram(program)

    // One triangle, bigger than the screen, covering it completely
    // (simpler and slightly faster than two triangles making a square).
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    for (const name of [
      'uResolution',
      'uScale',
      'uTime',
      'uSurface',
      'uFloor',
      'uBurst',
      'uSurfaceColor',
      'uDeepColor',
      'uAbyssColor',
      'uLightColor',
    ]) {
      uniforms[name] = gl.getUniformLocation(program, name)
    }
    sendColors()
  }

  /* ---------- Colours ---------- */

  function readColors() {
    const style = getComputedStyle(canvas)
    const read = (name, fallback) => style.getPropertyValue(`--ocean-${name}`).trim() || fallback
    // Shaders work with colours as 0 → 1, not 0 → 255.
    const toVec3 = (cssColor) => toRgb(cssColor).map((channel) => channel / 255)
    return {
      surface: toVec3(read('surface', FALLBACK_COLORS.surface)),
      deep: toVec3(read('deep', FALLBACK_COLORS.deep)),
      abyss: toVec3(read('abyss', FALLBACK_COLORS.abyss)),
      light: toVec3(read('light', FALLBACK_COLORS.light)),
    }
  }

  function sendColors() {
    gl.uniform3fv(uniforms.uSurfaceColor, colors.surface)
    gl.uniform3fv(uniforms.uDeepColor, colors.deep)
    gl.uniform3fv(uniforms.uAbyssColor, colors.abyss)
    gl.uniform3fv(uniforms.uLightColor, colors.light)
  }

  /* ---------- Drawing ---------- */

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (width === 0 || height === 0) return
    // Scale both sides by the same amount, so the pixel count (width ×
    // height) is at most maxPixels: hence the square root.
    const scale = Math.min(settings.renderScale, Math.sqrt(settings.maxPixels / (width * height)))
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
    gl.viewport(0, 0, canvas.width, canvas.height)
    if (active) draw(performance.now())
  }

  function clear() {
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  function draw(now) {
    const rect = getSurface()
    // The water is below the screen: nothing to draw.
    if (rect.top - WAVE_HEIGHT > window.innerHeight) {
      clear()
      return
    }
    // Where the canvas is on screen. The shader works in the canvas's
    // own pixels, so the surface and floor are measured from its top.
    // While the canvas moves with the page, the surface is always at the
    // same place in it, so the water is drawn in the same place and the
    // browser's scrolling moves it.
    const canvasTop = canvas.getBoundingClientRect().top

    const time = stillWater ? 0 : now / 1000 // the waves' clock, shared with the petals

    // Going under: a burst of bubbles, as if you'd just splashed in.
    const under = rect.top < 0
    if (under && !wasUnder) burstStart = time
    wasUnder = under
    const burst = stillWater ? 0 : Math.max(0, 1 - (time - burstStart) / settings.burstTime)

    gl.uniform2f(uniforms.uResolution, width, height)
    gl.uniform1f(uniforms.uScale, canvas.width / width)
    gl.uniform1f(uniforms.uTime, time)
    gl.uniform1f(uniforms.uSurface, rect.top - canvasTop)
    gl.uniform1f(uniforms.uFloor, rect.bottom - canvasTop)
    gl.uniform1f(uniforms.uBurst, burst)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function step(now) {
    draw(now)
    frame = requestAnimationFrame(step)
  }

  function start() {
    if (frame === null) frame = requestAnimationFrame(step)
  }

  function stop() {
    cancelAnimationFrame(frame)
    frame = null
  }

  /* ---------- Start ---------- */

  try {
    setUp()
  } catch (error) {
    console.warn(error.message)
    return noOcean
  }

  // If the graphics card resets, wait for it to come back, then rebuild.
  // preventDefault() tells the browser we want it back.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    stop()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    uniforms = {}
    setUp()
    resize()
    if (active) start()
  })

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  resize()

  return {
    setActive(value) {
      if (value === active) return
      active = value
      if (active) {
        start()
      } else {
        stop()
        clear()
        wasUnder = false
      }
    },
    refreshColors() {
      colors = readColors()
      sendColors()
    },
    destroy() {
      stop()
      resizeObserver.disconnect()
    },
  }
}
