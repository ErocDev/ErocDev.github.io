// Dot cover fragment shader (GLSL, run by WebGL on the graphics card).
//
// Draws the plain colour that covers the dot matrix as you scroll into
// the info section. It sits on its own canvas over the dots and never
// touches them: for each pixel it works out which dot it belongs to, how
// far that dot is covered, and how see-through the cover is there.
//
// Doing this per pixel on the graphics card is what makes it cheap: a
// scroll frame is one draw call, however many dots there are, instead of
// redrawing thousands of dots on the dot-matrix canvas.
//
// The grid matches features/dot-matrix.js exactly (same cell size,
// same centring), so the cover lines up with the dots under it.
//
// Coordinates are in CSS pixels with y going down, like the page.

#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uResolution; // canvas size, CSS px
uniform float uScale;     // drawing-buffer pixels per CSS pixel
uniform float uProgress;  // 0 = no dots covered → 1 = all covered
uniform float uCellSize;  // px between dot centres
uniform float uRadius;    // a dot's radius, px
uniform float uBand;      // how gradual each dot's fade is, as a share of the height
uniform float uScatter;   // how ragged the edge is: 0 = straight line, 1 = fully random
uniform vec3 uColor;      // the plain cover colour

// A random-looking number 0 → 1 for each dot; the same dot always gives
// the same number, so the ragged edge doesn't flicker while scrolling.
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  // This pixel in CSS px, y down (WebGL counts from the bottom).
  vec2 point = vec2(gl_FragCoord.x, uResolution.y * uScale - gl_FragCoord.y) / uScale;

  // Which dot's cell it's in, and that dot's centre. The grid is centred
  // like dot-matrix.js's: any leftover space split evenly on both sides.
  vec2 cells = ceil(uResolution / uCellSize);
  vec2 offset = (uResolution - cells * uCellSize) / 2.0;
  vec2 cell = floor((point - offset) / uCellSize);
  vec2 centre = offset + (cell + 0.5) * uCellSize;

  // When this dot is covered: mostly bottom first, plus a random nudge,
  // so the edge is a scattered dissolve rather than a straight line.
  float order = (1.0 - centre.y / uResolution.y) * (1.0 - uScatter) + hash(cell) * uScatter;
  float cover = clamp((uProgress * (1.0 + uBand) - order) / uBand, 0.0, 1.0);
  cover = cover * cover * (3.0 - 2.0 * cover); // smoothstep: gentle start and end

  // The dot shrinks as it's covered: outside its shrinking circle the
  // cover is solid, inside it's see-through by `cover`, so the dot also
  // fades into the colour. The gaps between dots fade in by `cover` too.
  // The circle's edge is softened over one screen pixel, so it isn't jagged.
  float distanceFromCentre = length(point - centre);
  float pixel = 1.0 / uScale;
  float shrunk = uRadius * (1.0 - cover);
  float outsideShrunk = smoothstep(shrunk - pixel, shrunk, distanceFromCentre);
  // Reaches one pixel past the dot's edge: the dot canvas softens its
  // circles' edges too, and stopping exactly at the radius left a faint
  // outline of each old dot showing.
  float insideDot = 1.0 - smoothstep(uRadius, uRadius + pixel, distanceFromCentre);
  // Where the dot used to be but has shrunk away: solid. In the gaps: `cover`.
  float alpha = mix(cover, 1.0, outsideShrunk * insideDot);
  // Not covered at all: nothing, so the dot's own edge isn't touched.
  alpha *= step(0.0001, cover);

  // Premultiplied alpha: the colour is multiplied by its own alpha.
  gl_FragColor = vec4(uColor * alpha, alpha);
}
