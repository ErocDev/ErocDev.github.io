// Dot matrix fragment shader (GLSL, run by WebGL on the graphics card).
//
// Draws a picture (or a video frame) as a grid of round dots, each the
// average colour of the part of the picture it covers, with a dark,
// soft copy of the picture showing in the gaps between them. It also
// draws the sweep, where each dot flips over like a card from the old
// picture to the new one, and the light the cursor trail leaves.
//
// It runs once for every pixel. Each pixel works out which dot's cell
// it's in, then whether it's inside that dot (dot colour) or in the
// gap around it (gap colour). Nothing is drawn dot by dot.
//
// The pictures come in already shrunk to one pixel per dot (see
// features/dot-matrix.js), so a dot's colour is one texture read:
// - read at the dot's centre, it's that dot's exact colour;
// - read anywhere else, the graphics card blends the four nearest dots'
//   colours ("linear filtering"). That smooth blend is the soft copy in
//   the gaps, so no separate blurred image is needed.
//
// Coordinates are in CSS pixels with y going down, like the page.

#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uResolution; // canvas size, CSS px
uniform float uScale;     // drawing-buffer pixels per CSS pixel
uniform float uCellSize;  // px between dot centres
uniform float uRadius;    // a dot's radius, px
uniform vec2 uGrid;       // columns, rows
uniform vec2 uOffset;     // the grid's top-left corner, px (it's centred)

uniform sampler2D uCurrent;   // the picture shown (or flipping in), one pixel per dot
uniform sampler2D uPrevious;  // the one flipping out, during a sweep
uniform float uHasPrevious;   // 1 if there is one; 0 = flip from the start colour
uniform float uBrightness;          // how bright the gaps are, 0 → 1 (current picture)
uniform float uPreviousBrightness;  // the same, for the previous picture
uniform sampler2D uLight;     // how lit each dot is by the cursor trail, 0 → 1

uniform vec3 uStart;      // the dots before the first picture
uniform vec3 uStartGap;   // the gaps before the first picture
uniform vec3 uHighlight;  // the sweep's line, and the trail's light

// The sweep: a line crossing the canvas diagonally from a corner.
uniform vec2 uSweepFrom;       // the corner: x 0 = left, 1 = right; y 0 = top, 1 = bottom
uniform float uSweepPosition;  // how far along the diagonal the line is, 0 → 1 + band
uniform float uSweepBand;      // how wide the band of flipping dots is

const float PI = 3.14159265;
// How thin a dot gets when it's edge-on mid-flip (share of its width).
// Not 0, so the edge-on dots still form a visible line.
const float EDGE_ON_WIDTH = 0.15;

void main() {
  // This pixel in CSS px, y down (WebGL counts from the bottom).
  vec2 point = vec2(gl_FragCoord.x, uResolution.y * uScale - gl_FragCoord.y) / uScale;

  // Which dot's cell it's in, and that dot's centre.
  vec2 cell = floor((point - uOffset) / uCellSize);
  vec2 centre = uOffset + (cell + 0.5) * uCellSize;
  // Where to read: the dot's own pixel (its exact colour), and this
  // pixel's own position (blended between dots, for the gaps).
  vec2 dotUv = (cell + 0.5) / uGrid;
  vec2 pointUv = (point - uOffset) / (uGrid * uCellSize);

  /* ---------- Flip ---------- */

  // How far this dot is along the sweep's diagonal, 0 → 1 from its
  // corner, and so how far it has flipped: 0 = old side, 1 = new side.
  vec2 fromCorner = mix(centre, uResolution - centre, uSweepFrom);
  float diagonal = (fromCorner.x + fromCorner.y) / (uResolution.x + uResolution.y);
  float flip = clamp((uSweepPosition - diagonal) / uSweepBand, 0.0, 1.0);

  vec3 front = uHasPrevious > 0.5 ? texture2D(uPrevious, dotUv).rgb : uStart;
  vec3 back = texture2D(uCurrent, dotUv).rgb;

  vec3 color = back;
  float widthScale = 1.0;
  if (flip <= 0.0) {
    color = front;
  } else if (flip < 1.0) {
    // Mid-flip: the dot narrows to edge-on at the halfway point, then
    // widens again showing its other side. The front fades to the
    // highlight as it turns away; the back fades from it as it turns in.
    widthScale = max(abs(cos(PI * flip)), EDGE_ON_WIDTH);
    color = flip < 0.5
      ? mix(front, uHighlight, flip * 2.0)
      : mix(uHighlight, back, (flip - 0.5) * 2.0);
  }

  // The cursor trail's light, on top of whatever the flip shows. Squared
  // so it fades out gently instead of stopping abruptly.
  float light = texture2D(uLight, dotUv).r;
  color = mix(color, uHighlight, light * light);

  /* ---------- Gap ---------- */

  // The gap shows the old picture until the dot has turned halfway, then
  // the new one: dark, soft copies of each.
  vec3 gap;
  if (flip < 0.5) {
    gap = uHasPrevious > 0.5 ? texture2D(uPrevious, pointUv).rgb * uPreviousBrightness : uStartGap;
  } else {
    gap = texture2D(uCurrent, pointUv).rgb * uBrightness;
  }

  /* ---------- The dot ---------- */

  // An ellipse (narrower mid-flip). `edge` is roughly how far outside
  // its rim this pixel is, in px (negative = inside), so the rim can be
  // softened over one screen pixel instead of looking jagged.
  vec2 radii = vec2(uRadius * widthScale, uRadius);
  float stretched = length((point - centre) / radii);
  float edge = (stretched - 1.0) * min(radii.x, radii.y);
  float inside = clamp(0.5 - edge * uScale, 0.0, 1.0);

  gl_FragColor = vec4(mix(gap, color, inside), 1.0);
}
