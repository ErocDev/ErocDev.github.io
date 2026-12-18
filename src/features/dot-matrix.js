// Dot matrix: draws a picture or a looping video onto a <canvas> as a
// grid of round dots, each filled with the average colour of the part of
// the picture it covers.
//
// Changing picture is a sweep: a bright line crosses the canvas from a
// corner, and each dot flips over (like a card) as it passes, from the
// old picture to the new one. On first load the "old picture" is a flat
// colour.
//
// How it's drawn: WebGL. The picture is shrunk to one pixel per dot (the
// browser averages the colours as it shrinks) and handed to the graphics
// card, where a shader (src/shaders/dot-matrix.frag) works out every
// screen pixel's colour at once: dot, gap, mid-flip or lit. A frame is
// one draw call, however many dots there are, which is what makes video
// possible: each new video frame is shrunk and handed over the same way.
// (It used to draw dot by dot on a 2D canvas, in JavaScript: fine for a
// still picture, far too slow to redo every frame.)
//
// Contract:
// - Fills the canvas's own CSS size (style it with CSS), like
//   `object-fit: cover`: the picture is cropped, never stretched.
// - A source ending in .mp4, .webm, .mov or .m4v is a video: it plays
//   muted and on a loop. Anything else is an image.
// - Colours come from CSS custom properties on the canvas:
//   --dot-matrix-start (before the first picture),
//   --dot-matrix-highlight (the sweeping line, and the trail's light) and
//   --dot-matrix-underlay-brightness (how bright the gaps are).
// - Adds `is-ready` to the canvas once the first dots are drawn, so CSS
//   can fade it in.
// - Redraws (and carries on any sweep) when the canvas changes size.
// - lightAt(x, y) briefly turns the dots around a point (in CSS pixels
//   from the canvas's top-left) towards the highlight colour; they fade
//   back on their own. Works during a sweep too.
// - setPaused(true/false) pauses or resumes a video (e.g. while it's
//   hidden under something). Videos also pause while the tab is hidden,
//   and don't play at all for people who prefer reduced motion.
// - Covering the dots with a plain colour while scrolling is done by
//   features/dot-cover.js, on its own canvas over this one.
// - While a picture is loading or sweeping in, isTransitioning() is true,
//   and TRANSITION_START / TRANSITION_END events fire on the canvas.
// - Without WebGL (very rare) the picture is shown plain, as the canvas's
//   CSS background: no dots, sweep or light.
// - Returns { setImage, getSource, isTransitioning, lightAt, setPaused, destroy }.

import { prefersReducedMotion } from '../lib/motion.js'
import { toRgb, mix } from '../lib/color.js'
// `?raw` is a Vite feature: imports the file's text as a string.
import fragmentSource from '../shaders/dot-matrix.frag?raw'

// Where a sweep can start from.
export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

// Fired on the canvas when a change of picture starts and finishes.
export const TRANSITION_START = 'dot-matrix:transition-start'
export const TRANSITION_END = 'dot-matrix:transition-end'

const DEFAULTS = {
  cellSize: 14, // px between dot centres
  gap: 2, // px of empty space between neighbouring dots
  reveal: true, // sweep in the first picture (otherwise it just appears)
  revealFrom: 'top-left', // corner the first sweep starts from
  revealDelay: 200, // ms before the first sweep starts
  revealDuration: 1600, // ms for the line to cross the whole canvas
  revealBand: 0.12, // width of the flipping band, as a share of the diagonal
  underlayBrightness: 0.35, // the gaps: 0 = black, 1 = as bright as the dots (CSS can override)
  lightRadius: 28, // px around a lit point that light up (see lightAt)
  lightFade: 700, // ms for a fully lit dot to fade back
  // The most drawing-buffer pixels per CSS pixel. The shader is cheap,
  // so full sharpness is fine; capped so 3× phone screens don't overdo it.
  maxRatio: 2,
}

const FALLBACK_START = '#13213f'
const FALLBACK_HIGHLIGHT = '#ffffff'

const VIDEO_FILE = /\.(mp4|webm|mov|m4v)$/i

// One big triangle that covers the whole canvas; the fragment shader
// then colours every pixel inside it (as in features/ocean.js).
const VERTEX_SOURCE = `
  attribute vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`

export function renderDotMatrix(canvas, { src, ...options }) {
  const settings = { ...DEFAULTS, ...options }

  // alpha: false: the canvas is always fully painted, so the page needn't
  // blend it with what's behind (slightly cheaper).
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false })
  if (!gl) return addFallback(canvas, src)

  let program = null
  let uniforms = {}
  let lightTexture = null

  // The grid of dots, and how lit each one is (see lightAt).
  let grid = null
  // A "layer" is one picture or video, shrunk to one pixel per dot and
  // held by the graphics card as a texture. `current` is the one shown
  // (or sweeping in); `previous` is the one being flipped away from.
  let current = null
  let previous = null

  let sweep = null // the running sweep: { from, startTime, position, resolve }
  let frame = null // requestAnimationFrame id
  let needsDraw = false
  let latestRequest = 0 // so a newer setImage() wins over a slower older one
  let requestedSrc = src // the picture shown, or on its way in
  let transitioning = false // loading or sweeping to a new picture
  let destroyed = false
  let paused = false // setPaused()
  let ready = false // drawn at least once (.is-ready)
  let colors = null

  // Dots currently lit by lightAt(), so the fade only visits those.
  const lit = new Set()
  let lightChanged = false
  let lastLightTime = 0

  /* ---------- WebGL setup ---------- */

  function compile(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`dot-matrix: shader didn't compile:\n${gl.getShaderInfoLog(shader)}`)
    }
    return shader
  }

  // Builds the program, the triangle and the light texture. Run again if
  // the graphics card resets (the WebGL "context" is lost), which throws
  // all of it away.
  function setUp() {
    program = gl.createProgram()
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SOURCE))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`dot-matrix: shader didn't link:\n${gl.getProgramInfoLog(program)}`)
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
      'uCellSize',
      'uRadius',
      'uGrid',
      'uOffset',
      'uCurrent',
      'uPrevious',
      'uHasPrevious',
      'uBrightness',
      'uPreviousBrightness',
      'uLight',
      'uStart',
      'uStartGap',
      'uHighlight',
      'uSweepFrom',
      'uSweepPosition',
      'uSweepBand',
    ]) {
      uniforms[name] = gl.getUniformLocation(program, name)
    }
    // Which texture slot each picture is read from (see draw).
    gl.uniform1i(uniforms.uCurrent, 0)
    gl.uniform1i(uniforms.uPrevious, 1)
    gl.uniform1i(uniforms.uLight, 2)
    gl.uniform1f(uniforms.uCellSize, settings.cellSize)
    gl.uniform1f(uniforms.uRadius, (settings.cellSize - settings.gap) / 2)
    gl.uniform1f(uniforms.uSweepBand, settings.revealBand)

    // Textures are rows of pixels; by default WebGL expects each row to
    // start on a multiple of 4 bytes. The light texture is one byte per
    // dot, and a row of dots can be any length, so: rows packed tight.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

    // Nearest, not linear: each dot reads its own light, with no blending.
    lightTexture = createTexture(gl.NEAREST)
  }

  // An empty texture. Linear filtering blends neighbouring pixels when
  // read between them (the shader uses that for the soft gaps); nearest
  // doesn't. Clamped at the edges, and no smaller copies ("mipmaps"):
  // WebGL 1 needs both for textures whose sizes aren't powers of two.
  function createTexture(filter) {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  /* ---------- Layout ---------- */

  // Sizes the canvas and works out the grid. Pictures are shrunk to one
  // pixel per dot, so they're shrunk again here for the new grid.
  function layOut() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return false

    const ratio = Math.min(window.devicePixelRatio || 1, settings.maxRatio)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    gl.viewport(0, 0, canvas.width, canvas.height)

    const { cellSize } = settings
    const columns = Math.ceil(width / cellSize)
    const rows = Math.ceil(height / cellSize)
    grid = {
      width,
      height,
      columns,
      rows,
      // Centre the grid, so any leftover space is split evenly.
      offsetX: (width - columns * cellSize) / 2,
      offsetY: (height - rows * cellSize) / 2,
      // Per dot, 0 = normal → 1 = fully lit (lightAt), and the same as
      // bytes (0 → 255) for the graphics card.
      light: new Float32Array(columns * rows),
      lightBytes: new Uint8Array(columns * rows),
    }
    // The old grid's lit dots are gone with it.
    lit.clear()

    gl.bindTexture(gl.TEXTURE_2D, lightTexture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, columns, rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, grid.lightBytes)

    for (const layer of [current, previous]) {
      if (layer) sampleLayer(layer)
    }
    return true
  }

  /* ---------- Layers (pictures and videos) ---------- */

  async function loadLayer(layerSrc) {
    const isVideo = VIDEO_FILE.test(layerSrc.split(/[?#]/)[0])
    const source = isVideo ? await loadVideo(layerSrc) : await loadImage(layerSrc)
    // A small canvas, one pixel per dot, to shrink the picture onto.
    const sampler = document.createElement('canvas')
    const layer = {
      isVideo,
      source,
      sampler,
      context: sampler.getContext('2d'),
      texture: createTexture(gl.LINEAR),
      // Read now, so a theme change (which brings a new picture) doesn't
      // change the gaps of the old one while it flips away.
      brightness: readBrightness(),
      newFrame: false, // a video frame not yet shrunk (see watchFrames)
      frameCallback: null,
    }
    if (isVideo) watchFrames(layer)
    return layer
  }

  // Videos: requestVideoFrameCallback calls back once for each frame the
  // video actually shows, so each frame is shrunk exactly once. A video
  // is usually 24 or 30 frames a second, while the screen refreshes 60
  // to 120 times: checking every screen refresh instead would mostly
  // redo the same frame. (currentTime is no use for telling: browsers
  // move it on smoothly between frames.)
  // Browsers without it (older ones) shrink a frame every refresh
  // instead (see render).
  function watchFrames(layer) {
    const video = layer.source
    if (!('requestVideoFrameCallback' in video)) return
    const onFrame = () => {
      layer.newFrame = true
      requestDraw()
      layer.frameCallback = video.requestVideoFrameCallback(onFrame)
    }
    layer.frameCallback = video.requestVideoFrameCallback(onFrame)
  }

  // Shrinks the layer's picture (or the video's current frame) to one
  // pixel per dot, cropped like `cover`, and hands it to the graphics
  // card. The browser averages the colours as it shrinks: each pixel
  // becomes its dot's colour.
  function sampleLayer(layer) {
    const { columns, rows } = grid
    const { sampler, context, source } = layer
    if (sampler.width !== columns || sampler.height !== rows) {
      sampler.width = columns
      sampler.height = rows
    }
    const width = layer.isVideo ? source.videoWidth : source.naturalWidth
    const height = layer.isVideo ? source.videoHeight : source.naturalHeight
    if (!width || !height) return

    // Set each time: resizing a canvas resets its settings.
    context.imageSmoothingQuality = 'high'
    const crop = coverCrop(width, height, columns / rows)
    context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, columns, rows)

    gl.bindTexture(gl.TEXTURE_2D, layer.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sampler)
    layer.newFrame = false
  }

  // Lets go of a layer: its texture, and for a video, the video itself
  // (emptying src stops it downloading and frees its memory).
  function releaseLayer(layer) {
    gl.deleteTexture(layer.texture)
    if (layer.isVideo) {
      if (layer.frameCallback !== null) layer.source.cancelVideoFrameCallback(layer.frameCallback)
      layer.source.pause()
      layer.source.removeAttribute('src')
      layer.source.load()
    }
  }

  // Plays or pauses the videos to match the situation.
  function updatePlayback() {
    const shouldPlay = !paused && !document.hidden && !prefersReducedMotion()
    for (const layer of [current, previous]) {
      if (!layer?.isVideo) continue
      const video = layer.source
      if (shouldPlay && video.paused) {
        // play() can be refused (e.g. a phone's low-power mode): then it
        // just stays on its first frame.
        video.play().then(requestDraw, () => {})
      } else if (!shouldPlay && !video.paused) {
        video.pause()
      }
    }
  }

  /* ---------- Drawing ---------- */

  // Asks for a frame. Calling it many times before the frame comes still
  // gives one frame.
  function requestDraw() {
    needsDraw = true
    if (frame === null && !destroyed) frame = requestAnimationFrame(render)
  }

  // Each frame: move the sweep on, fade the light, take in any new video
  // frame, then draw if anything changed. Keeps asking for frames while
  // something is moving, and stops when nothing is, so a still picture
  // costs nothing.
  function render(now) {
    frame = null
    if (!grid || !current) return
    let again = false

    let sweepDone = false
    if (sweep) {
      const progress = clamp((now - sweep.startTime) / settings.revealDuration, 0, 1)
      // Where the line is along the diagonal. It runs a little past 1,
      // so the dots in the far corner finish flipping.
      sweep.position = easeInOut(progress) * (1 + settings.revealBand)
      sweepDone = progress >= 1
      needsDraw = true
      again = !sweepDone
    }

    if (lit.size > 0) {
      fadeLight(now)
      again = true
    }
    if (lightChanged) {
      gl.bindTexture(gl.TEXTURE_2D, lightTexture)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, grid.columns, grid.rows, gl.LUMINANCE, gl.UNSIGNED_BYTE, grid.lightBytes)
      lightChanged = false
      needsDraw = true
    }

    // Videos: shrink each new frame (watchFrames flags them and asks for
    // this frame). Without frame callbacks, every refresh while playing.
    for (const layer of [current, previous]) {
      if (!layer?.isVideo) continue
      const watched = layer.frameCallback !== null
      if (layer.newFrame || (!watched && !layer.source.paused)) {
        sampleLayer(layer)
        needsDraw = true
      }
      if (!watched && !layer.source.paused) again = true
    }

    if (needsDraw) draw()
    if (sweepDone) endSweep()
    if (again) requestDraw()
  }

  function draw() {
    needsDraw = false
    const sweepPosition = sweep ? sweep.position : 2 + settings.revealBand // past the end: all flipped

    gl.uniform2f(uniforms.uResolution, grid.width, grid.height)
    gl.uniform1f(uniforms.uScale, canvas.width / grid.width)
    gl.uniform2f(uniforms.uGrid, grid.columns, grid.rows)
    gl.uniform2f(uniforms.uOffset, grid.offsetX, grid.offsetY)
    gl.uniform1f(uniforms.uHasPrevious, previous ? 1 : 0)
    gl.uniform1f(uniforms.uBrightness, current.brightness)
    gl.uniform1f(uniforms.uPreviousBrightness, previous ? previous.brightness : 0)
    gl.uniform3fv(uniforms.uStart, colors.start)
    gl.uniform3fv(uniforms.uStartGap, colors.startGap)
    gl.uniform3fv(uniforms.uHighlight, colors.highlight)
    gl.uniform2fv(uniforms.uSweepFrom, sweep ? sweep.from : [0, 0])
    gl.uniform1f(uniforms.uSweepPosition, sweepPosition)

    // Texture slots 0, 1 and 2 (set in setUp). With no previous picture
    // the current one fills its slot too: the shader doesn't read it
    // then, but every slot it names must hold something.
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, current.texture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, (previous ?? current).texture)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, lightTexture)
    gl.activeTexture(gl.TEXTURE0)

    gl.drawArrays(gl.TRIANGLES, 0, 3)

    if (!ready) {
      ready = true
      canvas.classList.add('is-ready')
    }
  }

  /* ---------- Sweep ---------- */

  // Flips every dot from `previous` to `current`, starting at `corner`.
  // Resolves when done (or when cut short by a newer picture).
  function runSweep(corner, delay) {
    return new Promise((resolve) => {
      sweep = {
        from: [corner.endsWith('right') ? 1 : 0, corner.startsWith('bottom') ? 1 : 0],
        startTime: performance.now() + delay,
        position: 0,
        resolve,
      }
      requestDraw()
    })
  }

  // Ends the sweep (done, or cut short): the new picture shows fully,
  // and the old one is let go.
  function endSweep() {
    if (!sweep) return
    const { resolve } = sweep
    sweep = null
    if (previous) {
      releaseLayer(previous)
      previous = null
    }
    requestDraw()
    resolve()
  }

  /* ---------- Showing pictures ---------- */

  // Tells listeners on the canvas when a change of picture starts and
  // ends (loading included), so things like buttons can wait for it.
  function setTransitioning(value) {
    if (value === transitioning) return
    transitioning = value
    canvas.dispatchEvent(new CustomEvent(value ? TRANSITION_START : TRANSITION_END))
  }

  async function show(newSrc, { animate, corner, delay = 0 }) {
    const request = ++latestRequest
    requestedSrc = newSrc
    setTransitioning(true)
    try {
      let layer
      try {
        layer = await loadLayer(newSrc)
      } catch {
        console.warn(`dot-matrix: couldn't load "${newSrc}"`)
        return false
      }
      // Ignore this one if the matrix was removed or a newer picture was
      // asked for while this one was loading.
      if (destroyed || request !== latestRequest || (!grid && !layOut())) {
        releaseLayer(layer)
        return false
      }

      endSweep() // a sweep still running finishes at once
      colors = readColors() // e.g. a new theme
      previous = current
      current = layer
      sampleLayer(current)
      updatePlayback()

      // (With no previous picture, the first one, it flips in from the
      // start colour.)
      if (animate && !prefersReducedMotion()) {
        await runSweep(corner, delay)
      } else {
        if (previous) {
          releaseLayer(previous)
          previous = null
        }
        requestDraw()
      }
      return request === latestRequest
    } finally {
      // Runs however this ended (done, failed, or overtaken). Only the
      // newest request ends the transition: an older one finishing
      // doesn't mean the newer one has.
      if (request === latestRequest) setTransitioning(false)
    }
  }

  /* ---------- Light (e.g. a cursor trail) ---------- */

  // Lights the dots within lightRadius of (x, y), brightest at the centre.
  // Only records the light; the frame loop fades and draws it, so calling
  // this many times per frame stays cheap.
  function lightAt(x, y) {
    if (!grid || !current) return
    const { cellSize, lightRadius } = settings
    // Only check the dots in the square around the point, not all of them.
    const firstColumn = Math.max(0, Math.floor((x - lightRadius - grid.offsetX) / cellSize))
    const lastColumn = Math.min(grid.columns - 1, Math.floor((x + lightRadius - grid.offsetX) / cellSize))
    const firstRow = Math.max(0, Math.floor((y - lightRadius - grid.offsetY) / cellSize))
    const lastRow = Math.min(grid.rows - 1, Math.floor((y + lightRadius - grid.offsetY) / cellSize))

    // Starting from nothing lit: the fade's clock starts now.
    if (lit.size === 0) lastLightTime = performance.now()

    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const i = row * grid.columns + column
        const centreX = grid.offsetX + (column + 0.5) * cellSize
        const centreY = grid.offsetY + (row + 0.5) * cellSize
        const distance = Math.hypot(centreX - x, centreY - y)
        // Smoothstep falloff: full in the middle, easing gently to 0 at
        // the edge, instead of a straight cone that ends in a hard rim.
        const edge = clamp(1 - distance / lightRadius, 0, 1)
        const strength = edge * edge * (3 - 2 * edge)
        // max: passing over a dot again tops it up instead of adding up.
        if (strength > grid.light[i]) {
          grid.light[i] = strength
          grid.lightBytes[i] = Math.round(strength * 255)
          lit.add(i)
          lightChanged = true
        }
      }
    }
    if (lightChanged) requestDraw()
  }

  // Dims every lit dot a little, by how long it's been.
  function fadeLight(now) {
    const fade = (now - lastLightTime) / settings.lightFade
    lastLightTime = now
    for (const i of lit) {
      grid.light[i] = Math.max(0, grid.light[i] - fade)
      grid.lightBytes[i] = Math.round(grid.light[i] * 255)
      if (grid.light[i] === 0) lit.delete(i)
    }
    lightChanged = true
  }

  /* ---------- Colours ---------- */

  function readBrightness() {
    const value = parseFloat(getComputedStyle(canvas).getPropertyValue('--dot-matrix-underlay-brightness'))
    return Number.isNaN(value) ? settings.underlayBrightness : value
  }

  // From CSS, as the 0 → 1 numbers shaders use. Read when a picture is
  // shown (so a theme change, which always brings one, picks them up),
  // not every frame: asking for computed styles is slow.
  function readColors() {
    const style = getComputedStyle(canvas)
    const start = toRgb(style.getPropertyValue('--dot-matrix-start').trim() || FALLBACK_START)
    const highlight = toRgb(style.getPropertyValue('--dot-matrix-highlight').trim() || FALLBACK_HIGHLIGHT)
    // The gaps before any picture has loaded: the start colour dimmed
    // the same way a picture's gaps are. Without this they'd show the
    // dark shade behind (a muddy grid in light mode).
    const startGap = mix([0, 0, 0], start, readBrightness())
    const toShader = (rgb) => rgb.map((channel) => channel / 255)
    return { start: toShader(start), startGap: toShader(startGap), highlight: toShader(highlight) }
  }

  /* ---------- Start ---------- */

  try {
    setUp()
  } catch (error) {
    console.warn(error.message)
    return addFallback(canvas, src)
  }

  // If the graphics card resets, wait for it to come back, then rebuild
  // everything it held (preventDefault() says we want it back).
  function handleContextLost(event) {
    event.preventDefault()
    cancelAnimationFrame(frame)
    frame = null
  }
  function handleContextRestored() {
    uniforms = {}
    setUp()
    for (const layer of [current, previous]) {
      if (layer) layer.texture = createTexture(gl.LINEAR)
    }
    if (layOut()) requestDraw()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost)
  canvas.addEventListener('webglcontextrestored', handleContextRestored)

  // On resize: lay out again and draw straight away (not next frame:
  // resizing the canvas clears it, and waiting would show a blank frame).
  // A running sweep just carries on at the new size.
  const resizeObserver = new ResizeObserver(() => {
    // The observer also fires once when it starts watching; ignore that
    // (and any other call where the size didn't really change).
    if (grid && canvas.clientWidth === grid.width && canvas.clientHeight === grid.height) return
    if (layOut() && current) draw()
  })
  resizeObserver.observe(canvas)

  document.addEventListener('visibilitychange', updatePlayback)

  show(src, {
    animate: settings.reveal,
    corner: settings.revealFrom,
    delay: settings.revealDelay,
  })

  return {
    // Sweeps to a new picture from `from` (one of CORNERS). Resolves to
    // true once shown, or false if it failed or was replaced by a newer one.
    setImage(newSrc, { from = 'top-left' } = {}) {
      return show(newSrc, { animate: true, corner: from })
    },
    // The picture shown, or the one on its way in (the latest asked for).
    getSource() {
      return requestedSrc
    },
    // True while a new picture is loading or sweeping in (the first one
    // included). TRANSITION_START / TRANSITION_END fire on the canvas
    // when this changes.
    isTransitioning() {
      return transitioning
    },
    lightAt,
    setPaused(value) {
      paused = value
      updatePlayback()
    },
    destroy() {
      destroyed = true
      resizeObserver.disconnect()
      document.removeEventListener('visibilitychange', updatePlayback)
      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)
      cancelAnimationFrame(frame)
      sweep?.resolve()
      sweep = null
      for (const layer of [current, previous]) {
        if (layer) releaseLayer(layer)
      }
    },
  }
}

/* ---------- Without WebGL ---------- */

// Shows each picture plain, as the canvas's CSS background (videos
// can't be: the start colour stays). Same methods, so main.js needn't
// know the difference.
function addFallback(canvas, src) {
  console.warn('dot-matrix: WebGL is not available, so the picture is shown plain')
  let shown = src
  function showPlain(newSrc) {
    shown = newSrc
    if (!VIDEO_FILE.test(newSrc.split(/[?#]/)[0])) {
      canvas.style.background = `center / cover no-repeat url("${newSrc}")`
    }
    canvas.classList.add('is-ready')
  }
  showPlain(src)
  return {
    setImage(newSrc) {
      showPlain(newSrc)
      return Promise.resolve(true)
    },
    getSource: () => shown,
    isTransitioning: () => false,
    lightAt() {},
    setPaused() {},
    destroy() {},
  }
}

/* ---------- Helpers (pure, no state) ---------- */

function loadImage(src) {
  const image = new Image()
  image.src = src
  // decode() waits until the image is downloaded *and* ready to draw.
  return image.decode().then(() => image)
}

// Resolves once the video's first frame is ready to draw.
function loadVideo(src) {
  const video = document.createElement('video')
  // Muted and inline: browsers only let videos play on their own when
  // they're silent, and phones would otherwise go full screen.
  video.muted = true
  video.loop = true
  video.playsInline = true
  video.preload = 'auto'
  return new Promise((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(video), { once: true })
    video.addEventListener('error', () => reject(video.error), { once: true })
    video.src = src
  })
}

// The part of a width × height picture to use so it fills `aspect`
// (width / height) without stretching: crop the sides or the top and
// bottom, centred.
function coverCrop(width, height, aspect) {
  if (width / height > aspect) {
    const cropWidth = height * aspect
    return { x: (width - cropWidth) / 2, y: 0, width: cropWidth, height }
  }
  const cropHeight = width / aspect
  return { x: 0, y: (height - cropHeight) / 2, width, height: cropHeight }
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

// Slow start, fast middle, slow end.
function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}
